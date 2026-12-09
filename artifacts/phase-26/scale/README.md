# Phase 26 native scale draft

작성한 하네스는 아직 실행하지 않았다. 정식 실행 파일을 대신 사용하지 않으며,
`src-tauri/target/release/candidates/phase-26-notebook/data-viewer.exe`의 acceptance
identifier와 0.26.0 버전을 확인한 뒤 실행한다. 실제 실행은 Root가 조율한다.

고정 진입점 제안:

- `phase26-scale-syntax`: `node --check scripts/phase26_native_client.mjs`, 이어서
  `node --check scripts/phase26_scale.mjs`.
- `phase26-scale`: `node scripts/phase26_scale.mjs`, `P26_SCALE_MODE=all`.
- 실패 범위 재실행: 같은 명령에 고정 환경 `P26_SCALE_MODE=typed`, `original`,
  `exports` 중 하나를 사용한다. 임의 입력 경로를 받지 않는다.

1M/10M Parquet 전체 선택을 native typed block으로 캡처하고 `.dvnb`를 저장·열며,
복원된 두 번째 64비트 정수가 `9007199254740993`인지 실제 native preview로 확인한다.
1GiB CSV는 원본 형식 그대로 동봉하고, 저장·열기 후 fixture SHA-256과 크기를 확인한다.
1M block 분석의 histogram/scatter는 실제 앱 UI를 통해 HTML과 두 Jupyter 모드로
내보낸다. HTML 문자열만 직접 쓰는 동작을 차트 내보내기 성능으로 취급하지 않는다.

1GiB 원본을 다시 저장하면서 실제 `write` 진행이 8MiB 이상인 시점에 취소한다.
취소 응답까지 지연 시간을 측정하고 기존 대상의 SHA-256이 보존되는지 확인한다.
작업이 너무 빨리 끝나 취소하지 못하면 0ms가 아니라 미측정·검토 필요로 기록한다.

메모리는 후보 PID와 시작 시각을 확인한 후 그 자식 WebView/worker만 합산한다.
500ms 간격 working set과 managed temp 사용량을 수집한다. 각 owned process의
Windows lifetime peak working set 합계를 사용한 보수적 상한도 기록하며,
baseline 대비 256MiB를 넘으면 원인 검토 없이 PASS로 처리하지 않는다.
과거 단계의 lifetime peak 때문에 실제 동시 peak보다 높게 나올 수 있다.

입력 크기, 출력 크기, managed temp peak, 작업 시간을 별도로 기록한다.
`kernel32.GetProcessIoCounters`로 각 소유 PID와 생성 시각별 read/write transfer
bytes와 operation count의 누적 차분을 측정한다. 이것은 파일·파이프를 포함한
Windows process logical I/O이며 물리 디스크의 고유 전송량과 구분한다.
다른 프로세스 전체를 열거하지 않고 확인된 부모 PID의 실제 자식만 재귀 조회한다.
카운터를 읽지 못하거나 알려진 자식이 최종 샘플 전에 종료되면 전체 차분은
`null`로 남기고, 관측 가능한 부분 차분과 누락 이유를 별도로 기록한다.
샘플 사이에 생성·종료한 프로세스는 관측할 수 없으므로 이 시나리오의 짧은 worker
생성 여부도 확인해야 완전한 worker coverage를 주장할 수 있다.

CPU 시간도 같은 PID/생성 시각별 scope baseline에서 차감한다. WebView/폰트/초기
화면 준비 후 baseline을 잡고, baseline RSS와 기존 lifetime peak를 모두 남긴다.
따라서 초기 WebView peak나 이전 작업 peak를 archive 증가량으로 단정하지 않는다.
백그라운드 원본 작업 및 temp 조회 probe의 작은 비용이 원시 차분에 포함됨을 명시한다.
8MiB typed batch 및 1MiB copy 상한은 Root/Data의 고정 Rust 계측 audit로 검증한다.
이 하네스에서 제공하지 않는 decoded batch peak는 `null`이며 임의 값을 만들지 않는다.

출력은 `.tmp/phase-26/scale/native-results.json` 및 같은 폴더의 draft 파일이다.
실행 간 WebView profile은 UUID별로 분리한다. acceptance storage 설정은 원래
값을 읽고 시나리오 종료 시 복원하며 정식 앱 설정은 사용하지 않는다.
