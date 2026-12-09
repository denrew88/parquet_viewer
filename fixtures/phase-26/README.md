# Phase 26 fixture inputs

`generate.py`는 `.dvnb` 저장·복원, 원본 재연결, HTML과 Jupyter 내보내기의 작은 입력과
typed oracle을 생성한다. PyArrow가 필요하며 기본 출력은 `.tmp/phase-26/fixtures/`다.
실행은 Root가 등록한 `node scripts/dev-check.mjs phase26-fixtures` 고정 진입점을 사용한다.
생성 CSV·Parquet·raw JSON과 대용량 파일은 Git에 넣지 않는다.

`security-v1.json`은 위 실행 기록과 다른, 검토된 고정 테스트 입력이다. 독립 작성한
38개 manifest·25개 ZIP·14개 로컬 경로 사례를 포함하며 Rust 테스트가 실제 parser에
전달한다. ZIP 바이트는 작은 base64 값으로 보존한다. 입력의 accepted 값을 구현 결과에
맞춰 바꾸지 않는다. `security_cases.py`로 로컬 사례를 다시 만들 수 있으며, 고정 입력
갱신은 변경 이유와 실제 동작을 검토해 반영한다.

- `customers.csv`: 3행, SQL에서 CSV all-text 모드와 명시적 CAST를 확인한다.
- `orders.parquet`/`orders.csv`: 48행, decimal·ns timestamp, NULL/빈 문자열과 작은 그룹을 포함한다.
- `typed-boundary.parquet`: 8행, signed/unsigned 경계, 인접 >2^53 정수, decimal128(38,18),
  ns timestamp와 UTC/Asia/Seoul 메타데이터, duration/date/time, 중복·빈 컬럼명, 악성 모양 문자열.
- `source-variants/`: 열 삭제·이름 변경·타입 변경·중복명과 같은 길이 내용 변경을 위한 입력.
- `golden.json`: 실제 typed schema·physical ordinal·순서별 정확한 값과 파일 해시.
  시간 값은 Python datetime으로 변환하지 않고 epoch 정수로 기록한다.

SQL A와 editor B는 golden에 별도로 기록한다. A는 주문과 고객을 조인하고 order_id로 정렬한다.
48행의 합계는 `762.00`, 첫 행은 `1,Seoul,Yoga,10.00,2.00`, 마지막은
`48,rare,rare,21.75,2.47`이다. Category counts는 Yoga=16,Run=16,Swim=15,rare=1이다.
선택 블록은 행 `[2,9)`, 열 ordinal `[4,0,3]`을 기준으로 순서·투영 보존을 검사한다.

`--scale 1000257 --scale 10000000`은 32,768행 배치의 추가 Parquet를 만든다.
`--original-bytes 1073741824`는 1GiB 이상 실제 CSV 원본을 스트리밍 생성한다.
대용량 생성/검증은 Root가 별도 고정 task로 등록한 뒤 수행한다. 기존 Phase 24/25의
precision/fidelity 및 100만 행 SQL-selection fixture는 해당 소유 경로에서 재사용한다.

이 fixture README는 테스트 통과 기록이 아니다. 전체 검증 계획과 결과는
`.tmp/phase-26/10-test-plan.md` 및 후속 독립 검토 기록을 따른다.
