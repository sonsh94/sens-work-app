/* Approved work-log rework analysis. Candidate decisions never mutate source logs. */
'use strict';
const { pool } = require('../../config/database');

const norm = value => String(value || '').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
const words = value => (String(value || '').toLowerCase().match(/[a-z]{3,}|[가-힣]{2,}/g) || [])
  .filter(w => !['check','work','작업','점검','교체','확인','발생','이상','수리','진행','결과'].includes(w));
const pm = value => (String(value || '').toUpperCase().match(/\bPM\s*[-_]?\s*([0-9]+)\b/) || [])[1] || '';
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : null;
const reason = row => {
  if (row.rework_reason) return row.rework_reason;
  const t = [row.task_cause, row.task_description, row.rework_detail].join(' ').toLowerCase();
  if (/부품\s*불량|part\s*(error|fail|defect)/i.test(t)) return '부품 이상 추정';
  if (/조립\s*불량|체결\s*불량|오조립|설치\s*불량/i.test(t)) return '조립·체결 추정';
  if (/조정\s*미흡|셋팅\s*오류|setting\s*error/i.test(t)) return '조정 추정';
  return '원인 미확인';
};
function compare(current, previous) {
  if (norm(current.group) !== norm(previous.group) ||
      norm(current.site) !== norm(previous.site) ||
      norm(current.line) !== norm(previous.line) ||
      !norm(current.equipment_name) ||
      norm(current.equipment_name) !== norm(previous.equipment_name)) return null;
  const a = pm(current.task_name), b = pm(previous.task_name);
  if (a && b && a !== b) return null;
  const gap = Math.round((Date.parse(current.task_date) - Date.parse(previous.task_date)) / 86400000);
  if (gap < 0 || gap > 30 || (gap === 0 && Number(previous.id) >= Number(current.id))) return null;
  const explicit = Number(current.is_rework) === 1 && Number(current.rework_ref_id) === Number(previous.id);
  const newer = [current.task_name,current.task_cause,current.task_description,current.task_result,current.rework_detail].join(' ').toLowerCase();
  const older = [previous.task_name,previous.task_description,previous.task_cause,previous.work_items].join(' ').toLowerCase();
  const overlap = [...new Set(words(older))].filter(w => w.length >= 3 && words(newer).includes(w)).slice(0,4);
  const causal = /교체\s*(후|이후)|작업\s*(후|이후)|수리\s*(후|이후)|설치\s*(후|이후)|after\s+(replacement|repair|work)|재발|다시\s*발생/i.test(newer);
  const score = (explicit ? 100 : 0) + (a && b ? 15 : 0) + Math.min(overlap.length,3) * 15 + (causal ? 25 : 0) + (gap <= 7 ? 10 : 0);
  if (!explicit && (score < 35 || !overlap.length)) return null;
  return {
    previous, gap, score, overlap, causal,
    level: explicit ? '확정' : causal && overlap.length ? '유력' : '검토 필요',
    evidence: explicit ? '작성자가 원작업 이력을 직접 연결함'
      : [gap + '일 전 동일 설비', a && b ? '동일 PM' : '', overlap.length ? '공통 표현: ' + overlap.join(', ') : '', causal ? '후속 이력에 작업 후/재발 표현' : ''].filter(Boolean).join(' · ')
  };
}

exports.get = async (req,res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error:'관리자만 조회할 수 있습니다.' });
  const from = date(req.query.from), to = date(req.query.to);
  if (!from || !to || from > to || (Date.parse(to) - Date.parse(from)) > 90*86400000)
    return res.status(400).json({ error:'조회 기간은 90일 이내로 선택하세요.' });
  const conn = await pool.getConnection(async c => c);
  try {
    const [rows] = await conn.query(
      "SELECT e.id,e.work_code,DATE_FORMAT(e.task_date,'%Y-%m-%d') task_date,e.`group` `group`,e.site,e.`line` `line`,e.equipment_name,e.equipment_type,e.task_name,e.task_description,e.task_cause,e.task_result,e.is_rework,e.rework_reason,e.rework_detail,e.rework_ref_id," +
      "(SELECT COALESCE(MAX(w.task_duration),0) FROM wl_worker w WHERE w.event_id=e.id) duration," +
      "(SELECT GROUP_CONCAT(COALESCE(m.item_name,wi.item_name_free) SEPARATOR ', ') FROM wl_work_item wi LEFT JOIN wl_work_item_master m ON m.id=wi.master_id WHERE wi.event_id=e.id) work_items " +
      "FROM wl_event e WHERE e.approval_status='APPROVED' AND e.work_type='MAINT' " +
      "AND e.task_date BETWEEN DATE_SUB(?, INTERVAL 30 DAY) AND ? ORDER BY e.task_date,e.id LIMIT 10001",
      [from,to]
    );
    if (rows.length > 10000) return res.status(422).json({error:'해당 기간 이력이 1만 건을 넘어 범위를 줄여주세요.'});
    const byEquipment = new Map(), items = [];
    for (const row of rows) {
      const key = [row.group,row.site,row.line,norm(row.equipment_name)].join('|');
      const prior = byEquipment.get(key) || [];
      if (row.task_date >= from && row.task_date <= to) {
        const matches = prior.map(p => compare(row,p)).filter(Boolean).sort((a,b)=>b.score-a.score || b.previous.id-a.previous.id);
        const linked = Number(row.is_rework) === 1 && row.rework_ref_id
          ? matches.find(m=>Number(m.previous.id)===Number(row.rework_ref_id)) : null;
        const best = linked || matches[0];
        if (best || Number(row.is_rework) === 1) {
          items.push({
            current:row, previous:best?.previous || null, level:best?.level || '연결 이력 없음',
            evidence:best?.evidence || 'Rework로 표시됐지만 기간 내 원작업 연결 근거가 없음',
            gap:best?.gap ?? null, score:best?.score || 0,
            reason:reason(row), confirmed:Number(row.is_rework)===1 && !!best && best.level==='확정'
          });
        }
      }
      prior.push(row);
      while (prior.length && Date.parse(row.task_date)-Date.parse(prior[0].task_date)>30*86400000) prior.shift();
      byEquipment.set(key,prior);
    }
    const inPeriod=rows.filter(r=>r.task_date>=from && r.task_date<=to);
    const confirmed=items.filter(i=>i.confirmed);
    const reasons={}; for(const i of confirmed) reasons[i.reason]=(reasons[i.reason]||0)+1;
    res.json({from,to,summary:{
      total:inPeriod.length,confirmed:confirmed.length,
      rate:inPeriod.length ? +(confirmed.length/inPeriod.length*100).toFixed(1):0,
      extra_minutes:confirmed.reduce((n,i)=>n+Number(i.current.duration||0),0),
      candidates:items.filter(i=>!i.confirmed).length,reasons
    },items:items.sort((a,b)=>b.current.task_date.localeCompare(a.current.task_date)||b.current.id-a.current.id)});
  } catch(err) {
    console.error('rework analysis error:',err);
    res.status(500).json({error:'재작업 분석 조회 오류'});
  } finally {conn.release();}
};
