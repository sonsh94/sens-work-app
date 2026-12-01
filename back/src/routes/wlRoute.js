/**
 * wlRoute.js
 * 새 스키마용 라우트
 * [추가] /events (조회), PUT /event/:id (수정), /export/excel (엑셀)
 */
'use strict';

const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/wlController');
const jwt     = require('../../config/jwtMiddleware');

// Validate every supplied worker before a manual submit, revision or resubmit.
const wlDao = require('../dao/wl_dao');
router.get('/workers', jwt, async (req, res) => {
  try { res.json({ names: await wlDao.getWorkerNames() }); }
  catch (err) { res.status(500).json({ error: '회원 목록을 불러오지 못했습니다.' }); }
});
async function validateWorkers(req, res, next) {
  const workers = req.body?.workers;
  if (workers === undefined || workers === null) return next();
  if (!Array.isArray(workers) || !workers.length) {
    return res.status(400).json({ error: '작업자를 최소 1명 이상 입력하세요.' });
  }
  try {
    const names = new Set(await wlDao.getWorkerNames());
    for (const worker of workers) {
      const name = typeof worker?.name === 'string' ? worker.name.trim() : '';
      if (!name || !names.has(name)) {
        return res.status(400).json({ error: '등록된 회원 이름과 정확히 일치해야 합니다: ' + (name || '(빈 이름)') });
      }
    }
    // Trim only outer whitespace; do not guess or autocorrect a person's name.
    req.body.workers = workers.map(worker => ({ ...worker, name: worker.name.trim() }));
    next();
  } catch (err) {
    res.status(503).json({ error: '회원 이름을 확인하지 못했습니다. 잠시 후 다시 시도하세요.' });
  }
}

// 마스터 데이터
router.get('/master/work-items', jwt, ctrl.getWorkItemMaster);
router.get('/master/parts',      jwt, ctrl.getPartMaster);

// 결재자 목록
router.get('/approvers', jwt, ctrl.getApprovers);

// 제출
router.post('/submit', jwt, validateWorkers, ctrl.submit);
router.get('/rework-candidates', jwt, ctrl.getReworkCandidates);

// 대기 목록 / 반려 목록
router.get('/pending',        jwt, ctrl.listPending);
router.get('/rejected/mine',  jwt, ctrl.listMyRejected);

// [추가] 전체 이벤트 조회 (wl_read 페이지용)
router.get('/events', jwt, ctrl.listEvents);

// [추가] 엑셀 데이터 조회
router.get('/export/excel', jwt, ctrl.exportExcel);

// 단건 상세 / PATCH / PUT
router.get('/event/:id',   jwt, ctrl.getOne);
router.patch('/event/:id', jwt, validateWorkers, ctrl.patchOne);
router.put('/event/:id',   jwt, validateWorkers, ctrl.updateEvent);  // [추가] 승인 후 수정
router.delete('/event/:id', jwt, ctrl.deleteEvent); // [추가] 삭제

// 재제출 / 승인 / 반려
router.post('/event/:id/resubmit', jwt, validateWorkers, ctrl.resubmit);
router.post('/event/:id/approve',  jwt, ctrl.approve);
router.post('/event/:id/reject',   jwt, ctrl.reject);

module.exports = router;
