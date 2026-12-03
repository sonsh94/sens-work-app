# S-WORKS 운영 인수인계

## 현재 확인 범위

GitHub 기준은 `main`의 `c3de360907c9afe4f6f2e31805ab5347b9e3e94b`다. Codex의 GitHub 연결 계정은 `minhok96-cmd`다. 운영 IP의 공개 홈은 브라우저에서 HTTP 200과 제목 S-WORKS를 반환했다. 운영의 홈 HTML, index.css, index.js는 이 커밋의 대응 파일과 바이트가 모두 다르다. 차이가 어느 배포 디렉터리, 변경 또는 프록시에서 비롯됐는지는 서버 확인이 필요하다. 현재 Codex에서 SSH 22번과 MySQL 3306번은 연결이 거부됐다.

## 코드와 데이터 흐름

| 영역 | GitHub 기준 확인 위치 |
| --- | --- |
| 기동·정적 파일·라우팅 | `back/index.js`, `back/config/express.js`, `front/`, MySQL 연결은 `back/config/database.js` |
| MyWorks | `front/index.html`의 `myworks-execution.html` 링크와 `front/js/home-portal.js`의 메뉴. 대상 페이지, 동기화 방식, 인증 주체는 운영에서 확인한다. |
| 작업이력 | `front/worklog.html`, `front/readworklog.html`, `back/src/routes/worklogRoute.js`, `back/config/express.js`의 승인 라우팅, `workLogController.js` |
| PCI | `front/pci.html`과 장비별 페이지 → `/api/pci` → `pciRoute.js`, `pciController.js`, `pciService.js`, `pciDao.js`. 집계에는 `pci_daily_summary`, `pci_manual_credit`, 체크리스트 응답이 쓰인다. 이벤트 상세는 `pci_event_fact`와 `wl_event`를 연결한다. |
| SECM | `front/SECM.html`, `front/js/SECM.js` → `/api/secm` → `SECMRoute.js`, `SECMController.js` → `userDB`. 엑셀 내보내기 경로도 있다. |
| Workload | `front/workload.html`, `front/js/workload.js`의 작업 로그 조회. 별도로 `/wl` → `wlRoute.js`, `wlController.js`, `wl_dao.js`에서 이벤트와 승인을 처리한다. 해외 Workload는 `front/overseas-workload.html` → `/wl/overseas-workload` → `overseasWorkloadController.js`에서 승인 이벤트 `wl_event`와 작업자 `wl_worker`를 읽고 `services/overseasWorkload.js`에서 집계한다. |
| 로그 | `back/config/winston.js`의 `log/%DATE%-app.log`는 실행 작업 디렉터리 기준이다. 운영 PM2 로그는 실제 계정의 앱 설정에서 확인한다. 현재 GitHub 이력에 과거 로그 경로가 추적돼 있으므로 신규 커밋은 허용 경로만 명시적으로 스테이징한다. |
| 자동 작업 | 실제 서비스 계정의 crontab, `/etc/cron.d`, systemd timers, MySQL event scheduler를 조사한다. MyWorks 및 PCI 갱신의 운영 실행 주체·주기·실패 로그를 서버에서 확인한다. |

기존 테스트는 저장소 루트에서 `node --test back/tests/*.test.js`로 실행한다. 루트와 백엔드의 `npm test`는 기본 실패 스텁이다.

## 최초 서버 점검과 보존

1. 접속 후 `id -un`과 `hostname`으로 서버와 계정을 확인한다. 운영 관리 권한이 있는 계정에서 아래 명령으로 PM2 데몬 소유자, 서비스 관리자, 리스너를 확인한다. 실제 계정으로 `pm2 describe index`를 실행하고 실행 경로, cwd, PM2 홈, 로그 위치를 서버 내부에 기록한다. 사용자 지정 `PM2_HOME`이 있으면 같은 값을 사용한다.

   ```sh
   ps -eo user,pid,comm | awk 'NR == 1 || /PM2|node/'
   systemctl list-units 'pm2*' --all
   systemctl list-timers --all
   sudo ss -lntp
   ```

2. 체크아웃 소유자 계정에서 앱 외부의 접근 제한 백업 디렉터리를 만든다. `df -h`와 `du -sh /home/ubuntu/sens-work-app`로 여유 공간을 확인하고, 검토한 `ops/capture-production.sh`를 임시 경로에 복사해 실행한다.

   ```sh
   install -d -m 700 "$HOME/sworks-private-backups"
   bash /접근제한경로/capture-production.sh "$HOME/sworks-private-backups"
   ```

   스크립트는 앱 디렉터리 전체(.git, 미추적 및 무시 파일 포함)를 서버 내부에 보존한다. 앱 밖의 심볼릭 링크 대상, DB, 시스템 설정은 별도 백업한다. 파일이 활발히 쓰여 tar가 실패하면 일관된 스토리지 스냅샷 또는 작업 중지 시간을 사용한다. `archive-verified`와 `comparison-complete`를 각각 확인한다. 비교는 별도 Git 디렉터리에서 수행되며 `committed-diff.z`는 GitHub main과 운영 HEAD, `worktree-status.z`와 `worktree-diff.z`는 운영 작업 트리와 HEAD의 관계를 기록한다. 결과에는 내부 경로가 포함되므로 서버 안에서 확인한다.

3. 운영의 변경을 기능 코드, 런타임 설정과 비밀, 생성물, 데이터로 분류한다. 공유할 파일은 승인된 소스 경로 단위로 검토 후 별도 브랜치에서 통합한다. 운영 작업 트리에서 `git reset --hard`, `git clean`, 일괄 `git pull`을 실행하지 않는다.

## 배포 및 복구 절차의 검증 순서

1. 첫 시험 변경은 공개 홈에 표시 변화가 없는 메타 태그 한 개를 추가한다. 현재 운영 서빙 경로에서 파일을 찾아 해시와 변경 전 브라우저 기준값을 기록한다. GitHub의 홈 파일 전체가 운영과 다르므로 운영본을 기준으로 태그 한 개만 적용한다.
2. 직전 파일을 제한 디렉터리에 보존하고 체크섬을 확인한다. 대상과 같은 파일시스템의 임시 파일에서 변경을 검증하고, 기존 소유자·그룹·권한을 유지한 뒤 원자적으로 교체한다. 동시 변경을 막고 실제 서빙 경로를 확인한다.
3. 프록시 또는 정적 서버에서 소스를 즉시 읽는 경우 이 시험에는 PM2 재시작이 필요 없다. 백엔드 시험은 기동 설정을 확인한 뒤 검증된 PM2 실행 계정과 PM2 홈에서 `pm2 restart index`를 실행한다. 부팅 설정은 변경 작업에 포함된 경우에만 별도로 갱신한다.
4. 캐시 없이 운영 공개 URL을 브라우저에서 열어 HTTP 상태, S-WORKS 제목, 태그를 확인한다. 관리자와 합의한 테스트 계정으로 핵심 경로를 읽기 전용으로 검증한다. 백엔드 변경 시 로컬 헬스 체크와 PM2 상태 및 최근 오류도 확인한다.
5. 백업 파일을 동일한 방식으로 복원한다. 원래 해시, 태그 제거, 서비스 상태를 확인한다. 코드와 DB를 함께 바꾼 배포는 스키마 호환성을 확인하고 데이터 복구를 별도로 수행한다.
6. 반복 배포는 검토된 커밋을 별도 릴리스 디렉터리에 준비한 후 잠금, 사전 체크, 전환, 상태 확인, 이전 릴리스 복귀를 자동화한다. 직접 접속 경로가 없으면 서버 사설 경로에 닿는 별도 배포 호스트와 GitHub Actions의 보호된 `production` 환경을 사용한다. 배포 실행기는 공개 브랜치와 PR 코드를 실행할 수 없는 구조로 두며, 운영 서버의 서비스 계정과 분리한다. 현재 운영 기동 경로와 복구가 검증되기 전에는 자동 배포를 활성화하지 않는다.

## DB 권한과 변경

운영 서버 접속 후 DBA가 확인한 로컬 소켓 또는 사설 경로와 민호 전용 계정을 사용한다. MySQL 공개 인바운드를 열 필요는 없다. 비밀번호는 조직의 비밀 저장소에 등록한다.

```sh
mysql --protocol=SOCKET -u sworks_minho_ro -p work_log_db \
  -e 'SELECT CURRENT_USER(), DATABASE(), VERSION(); SHOW GRANTS; SELECT 1;'
```

기본은 필요한 테이블의 SELECT 권한이다. DBA가 실제 테이블과 계정의 호스트 조건을 확인한 후, 예를 들어 조회 범위에 `wl_event`가 포함되면 `GRANT SELECT ON work_log_db.wl_event TO 'sworks_minho_ro'@'localhost';`를 부여한다. 별도 변경 계정에 보정 대상의 UPDATE(필요 시 INSERT 또는 DELETE)와 해당 마이그레이션에 필요한 ALTER, CREATE, INDEX 등의 권한만 기간을 정해 부여한다. 권한은 `SHOW GRANTS`와 승인된 테스트 대상에서 확인한다.

데이터 보정은 동일 조건으로 대상 키와 행 수를 먼저 확인하고, 복구에 필요한 이전 값 또는 DBA 백업을 비공개로 저장한다. InnoDB DML은 트랜잭션에서 시행하고 변경 건수와 결과 검증 뒤 커밋한다. DDL의 암묵적 커밋을 고려해 복제 환경에서 복구를 시험하고 마이그레이션별 복구 SQL 또는 복원 계획을 준비한다. 백업은 DBA가 실제 엔진과 객체 유형에 맞게 수행하고 격리된 DB에서 복원을 시험한다. 운영 DB 조회, 변경, 백업, 복원은 아직 실증 전이다.

## Actions에서 운영 접속 개통

GitHub 호스팅 러너의 [연결 시험](https://github.com/sonsh94/sens-work-app/actions/runs/47035043067)에서 운영 IP의 SSH 22번 TCP 연결과 공개 홈 HTTP 200을 확인했다. 다음 단계는 [전용 계정 인증 시험](https://github.com/sonsh94/sens-work-app/actions/runs/47035151104)이다. 이 단계에서 허용하는 명령은 `/usr/bin/id -un` 하나다.

1. 민호 PC의 PowerShell에서 `ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\sworks-actions-audit" -C "sworks-actions-audit"`를 실행한다. 이 자동화 전용 키는 무인 실행을 위해 암호 문구 입력에서 Enter를 두 번 누른다. 생성된 `.pub`만 운영 관리자에게 전달한다. 민호가 직접 PuTTY에서 사용할 키는 PuTTYgen에서 별도로 생성해 암호가 설정된 개인키로 보관하고, SSH 공개키만 운영 관리자에게 등록한다.
2. 기존 관리자가 신뢰된 운영 세션에서 `sworks-audit` 전용 계정을 생성한다. 계정이 이미 있다면 용도를 확인하기 전 아래 등록을 진행하지 않는다. sudo, DB, 앱 파일 쓰기 권한은 이 인증 시험에 필요하지 않다.

   ```sh
   sudo adduser --disabled-password --gecos "" sworks-audit
   sudo install -d -m 700 -o sworks-audit -g sworks-audit /home/sworks-audit/.ssh
   read -r audit_pub  # 전달받은 ssh-ed25519 공개키 한 줄을 붙여넣는다
   printf 'restrict,command="/usr/bin/id -un" %s\n' "$audit_pub" |
     sudo tee -a /home/sworks-audit/.ssh/authorized_keys >/dev/null
   sudo chown sworks-audit:sworks-audit /home/sworks-audit/.ssh/authorized_keys
   sudo chmod 600 /home/sworks-audit/.ssh/authorized_keys
   sudo awk '{print "13.125.122.202", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub
   ```

3. 저장소 관리자가 **Settings → Environments → sworks-production-audit**에서 배포 가능 브랜치를 **Selected branches and tags → Branch → ops/minho-runner-check**로 설정한다. **Environment secrets**에 `SWORKS_AUDIT_SSH_KEY`는 PC의 자동화용 키 파일(`.pub` 없는 파일) 전체를, `SWORKS_SSH_KNOWN_HOSTS`는 위 마지막 명령의 호스트 공개키 한 줄을 넣는다. 개인키는 GitHub Secret 입력란에만 입력한다.
4. 인증 시험을 다시 실행해 `Authenticated as sworks-audit and confirmed the server command.`를 확인한다. 이후 보존과 배포 권한은 실제 서비스 계정 및 배치 구조를 확인한 다음 별도 명령 또는 전용 배포 계정으로 구성한다. 공개 저장소의 Actions 출력은 접속 상태와 공개 화면 검증에 한정한다. 내부 자료, DB 결과, 설정값은 서버 내부 또는 조직의 비공개 저장소에서 다룬다.

## 2026-12-03 운영 검증 결과

- 민호 전용 PuTTY 키로 `ubuntu` 수동 접속을 확인했다. Codex Cloud에서 운영 SSH 22번 직접 접속은 거부됐다. 운영 시험 명령은 민호가 PuTTY에서 실행했고 Codex가 공개 브라우저 응답을 검증했다. Actions 인증 및 운영 배포 연결은 보류했다.
- 관리자 권한으로 앱 폴더 전체를 서버 내부 `/var/backups`에 보존하고 압축 파일 목록 검사와 SHA-256 검증을 통과했다. MySQL 백업과 전체 폴더 복원은 별도 검증이 필요하다.
- 운영 HEAD `db35e07f5e3a4d0fcbc23ba1443186ac7a3ac764`와 GitHub main 사이에 23개 경로 차이가 있었다. 운영 HEAD 기준 추적 파일 변경 203개와 무시 규칙에 해당하지 않는 미추적 파일 3,427개를 확인했다. 상세 목록은 운영 서버의 제한된 백업 디렉터리에 있다. 소스 분류와 GitHub 통합은 후속 작업이다.
- 운영 백엔드는 `ubuntu`의 PM2 아래에서 `/home/ubuntu/sens-work-app/back/index.js`를 실행한다. 작업 디렉터리는 프로젝트 루트이고 Node는 3001, Nginx는 80과 443을 수신한다. 정적 시험 중에는 재시작하지 않았다.
- 운영 홈 응답과 `front/index.html`의 원본 해시가 동일함을 확인하고, 해당 파일에 시험 메타 태그 한 줄을 적용했다. 외부 브라우저에서 HTTP 200, S-WORKS 제목, 태그 값 `minho-handover-v1`을 확인했다. 복구 뒤 서버 파일 및 외부 응답의 원본 SHA-256 일치와 외부 브라우저에서 태그 제거를 확인했다. [운영 시험 도구](https://github.com/sonsh94/sens-work-app/blob/d22e34647f6c0130d52f315f2e204a708536b61f/ops/production-smoke.sh)는 이 시험의 원본 해시를 기준으로 동작한다.
- 인증된 업무 화면, 백엔드 재시작과 복구, DB 접속 및 권한은 미검증이다.
