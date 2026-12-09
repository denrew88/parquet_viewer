# Phase 26 — 사전 품질 검증 계획 (draft)

실행 모드: 구현 전 테스트 설계. 작성일: 2026-12-06.
기준: [범위와 공통 계약](00-scope.md), 사용자의 통합 Phase 26 요청,
`AGENTS.md`, `docs/PROJECT_SPEC.md`, `docs/DEVELOPMENT_PLAN.md`,
`docs/UI_VALIDATION.md`, `docs/PLAYWRIGHT.md`, `docs/AI_WORK_POLICY.md`.
Phase 25 완료 상태와 기존 미커밋 문서는 보존한다. 이 계획과 새 증거는 정식 승격 전
`.tmp/phase-26/`에 유지한다. 작성 시점에 제품 구현과 아래 테스트 실행은 하지 않았다.

## 판정과 담당

- R: Root — 공통 DTO, archive/transaction, commands, exports, 공유 설정과 통합.
- D: Rust Data — source identity, typed snapshot, lease, results/blocks import.
- U: Frontend UX — UI/dirty/restore adapters, workspace/grid/zoom 상태.
- Q: Quality — fixture/golden, 독립 E2E·offline·Jupyter·native·성능 검토.
- 구현 담당이 자신의 단위 테스트를 작성하고 Q가 통합 후 독립 검증한다.
- 상태는 미실행, PASS, FAIL, BLOCKED를 구분한다. 필수 미실행 또는 BLOCKED가 있으면
  Phase 전체를 완료하지 않는다. 정식 승격 여부와 검증 PASS는 별개다.
- 모든 실행은 Root가 등록한 `node scripts/dev-check.mjs TASK [FILTER]`를 사용한다.
  아래의 Phase 26 task 명칭은 예정된 고정 진입점이며 등록·dry-run 확인 전 실행하지 않는다.
  기존 전체 suite는 코드 확정 뒤 한 번 수행하고 실패 범위만 재실행한다.

## 공통 모델·타입·출처

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-001 | 파일·탭·결과·블록·시트·카드 영구 ID와 runtime ID 분리 | Rust/TS unit + wire parity. 저장 manifest에는 이전 document/session/run/result/query/block runtime ID가 없고 복원 mapping은 새 ID로 일대일 연결된다. 서로 다른 종류의 잘못된 참조·중복 ID는 거부한다. | R/U/D, Q 독립 |
| T-P26-002 | SQL A 성공 후 editor B, source alias/column mode 변경 | native 통합 + component. editor는 B, saved result와 pinned chart provenance는 A 및 A 당시 bindings다. B나 현재 alias로 성공 출처를 덮지 않는다. 결과에 `Saved result`/기준 시점이 보이고 실행은 0회다. | U/D, Q |
| T-P26-003 | 파일/SQL 결과 필터·다중 sort·열 reorder/hide/width, sheet/card order·크기·제목, 모든 chart options/zoom | unit + 3 viewport E2E + native. committed 분석 보기와 명시적 열 순서가 동일하다. 임시 page/cache/request ID는 저장하지 않는다. zoom은 새 view key로 재적용되며 초기 계산 후 소실되지 않는다. | U, Q |
| T-P26-004 | follow-tab, pinned-result, file, block 연결과 orphan 결과/원본 | graph unit + native. rerun은 follow만 바꾸고 pinned/block은 유지한다. 저장 전에 닫힌 tab/source의 필요한 provenance descriptor가 누락되지 않는다. 마지막 owner release와 중복 card 공유가 정확하다. | R/D/U, Q |
| T-P26-005 | 일반 마지막 결과 포함 on/off, mandatory pinned/block | archive + UI/native. off여도 pinned/block 데이터는 저장된다. 빠진 일반 결과는 SQL/schema/provenance만 보존하고 `Result not included — Run…` 상태이며 빈 결과·성공 상태로 위장하지 않는다. 원본 없이 포함 result/block 페이지·차트·미리보기를 읽는다. | R/D/U, Q |
| T-P26-006 | signed/unsigned 64-bit 경계, >2^53 인접 값, decimal128 scale, timestamp ns/tz, NULL/empty | Arrow/Parquet roundtrip + native cell raw + Python. 값과 Arrow logical schema를 별도 비교한다. int/decimal/temporal을 JSON float/표시 문자열로 변환하지 않는다. NULL과 empty, invalid 원문 정책과 표시를 구분한다. | D, Q |
| T-P26-007 | 중복/빈/Unicode 컬럼명, physical ordinal, reversed/filtered rows | Rust snapshot/import + notebook. display name은 원형, ID는 물리적 ordinal로 고유하다. selected column order·duplicate labels·안정적 동률 row order가 동일하다. SQL column mode도 당시와 동일하다. | D/R/U, Q |
| T-P26-008 | format/version/schema/limits 오류와 migration 정책 | Rust/TS 같은 경계 fixture. v1만 정확하게 수용, 누락/타입 오류/미지원 버전/과도한 문자열·숫자/nonfinite/잘못된 enum·참조를 일관되게 거부한다. 향후 migration은 원본 변경 없는 explicit 단계 원칙을 문서화한다. | R/U, Q |

## 저장·복원·수명·실패

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-009 | New/Open/Save/Save as/Ctrl+S 및 이름 `매출분석.dvnb` | component + native dialogs. 영어 메뉴와 확장자 일관, 기존 source file 열기 기능 유지. initial save, same-path save, new-path copy 정상이며 Save as 뒤 active path 변경을 확인한다. | U/R, Q |
| T-P26-010 | dirty/save/discard/cancel; 닫기·New·다른 notebook Open | component + 실제 Tauri close. cancel은 현재 상태 유지, discard는 요청만 수행, save 취소/실패는 close/open을 진행하지 않는다. 성공 뒤에만 close한다. editor focus Ctrl+S는 SQL 텍스트나 grid shortcut과 충돌하지 않는다. | U/R, Q |
| T-P26-011 | save 시작 후 editor 변경/rerun/source configure/card 삭제/tab 닫기 | deterministic barrier backend + native race. immutable revision과 lease를 저장 전에 확보한다. archive는 한 시점만 담고 삭제된 owner의 데이터가 중간 해제되지 않는다. 저장 후 추가 편집은 dirty다. 완료·실패·취소 각각 lease 수 원복. | R/D/U, Q |
| T-P26-012 | Included original이 저장 중 변경됨; same size/mtime 변조 | IO barrier + file identity/hash. metadata-only 검사는 내용 검증이라고 부르지 않는다. 변경된 source를 섞어 저장하지 않고 실패/재선택으로 끝낸다. archive 기존 bytes는 동일하다. | R/D, Q |
| T-P26-013 | cancel 단계: hash, snapshot, archive copy, flush/commit 직전; IO fault/ENOSPC | failure injection unit + native cancel. 기존 target hash 그대로, 새 대상이면 정상 notebook이 남았다고 표시하지 않는다. partial/lock/staging은 정리되며 Cancel은 terminal commit 뒤 success를 뒤집지 않는다. | R/D/U, Q |
| T-P26-014 | 동일 target의 같은/다른 process save, symlink/path alias, 외부 수정 | transaction tests + 2 native processes. canonical target 하나의 writer, expected fingerprint mismatch는 conflict. 외부 변경/새로 생긴 target을 묵시적으로 덮지 않는다. lock 범위·stale recovery 명시. | R, Q |
| T-P26-015 | truncated ZIP/CRC 오류/manifest만 정상이나 snapshot 손상; open cancel | archive + staged restore + UI. 현재 workspace를 부분 교체하지 않는다. stage rollback은 신규 리소스만 해제하고 이전 결과/문서/dirty를 보존한다. 오류는 사용자용 typed message다. | R/D/U, Q |
| T-P26-016 | process 강제 종료: temp write 후, flush 전후, replace 전후 | child-process harness. 다시 시작하면 이전 완전 파일 또는 새 완전 파일만 열리며 torn target 없음. 앱 소유 partial recovery/cleanup과 bounded disk 회수 확인. partial ZIP 갱신은 채택하지 않는다. | R, Q |
| T-P26-017 | 완전 앱 종료/프로세스 재시작 후 notebook 복원 | 실제 release/draft native. 이전 runtime/cache/localStorage에 의존하지 않고 새 process에서 값·provenance·tabs/sheets/cards 복원. 자동 SQL 실행 0회. old async callbacks가 새 notebook을 덮지 않는다. | R/D/U, Q |
| T-P26-018 | max source/tab/sheet/card/block/result 수와 작업 중 중복 버튼 | unit + component. 기존 64 docs/8 SQL tabs/12 sheets/24 cards, result/block limits 및 format cap은 같은 경계값에서 검사한다. 연속 Open/Save/Cancel의 operation epoch와 stale responses가 정확하다. | R/D/U, Q |

## 원본 동봉·재연결과 ZIP 보안

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-019 | source별 include와 예상량, 여러 card의 같은 source | native archive inspection + UI. 원래 CSV/Parquet bytes/hash 동일, 하나의 source payload만 존재한다. manifest+mandatory snapshots+선택 source의 예상량과 compression 정책 표시. 선택하지 않은 원본은 payload에 없다. | R/U, Q |
| T-P26-020 | 외부 source 이동/삭제/내용변경, Locate exact file | native + schema fixture. missing/changed 상태와 metadata mismatch/hash mismatch 구분. Locate 뒤 영구 ID/alias/card 유지. 원본 미존재 동안 포함 result/block은 계속 읽힌다. changed source를 과거 snapshot과 동일 데이터라고 표시하지 않는다. | D/U/R, Q |
| T-P26-021 | Locate에 열 삭제·이름변경·타입변경·중복명·타 포맷·다른 CSV profile | unit + native. 영향을 받은 axis/filter/view/source item 표시. ambiguous mapping은 자동연결하지 않는다. 동일 schema/hash 경로만 정상 재연결, 다른 데이터 수용이 필요한 경우 명시적 사용자 선택과 dirty/provenance 구분. | D/U, Q |
| T-P26-022 | notebook을 원래 source가 없는 다른 디렉터리로 복사 | native independent process. included source를 관리 staging에서 읽고 SQL alias와 CSV profile을 복원한다. 원래 절대 경로를 fallback으로 읽어 성공을 위장하지 않는다. 원본 dir에 파일을 쓰지 않는다. | R/D, Q |
| T-P26-023 | ZIP direct Parquet 실험 및 대안 계측 | 현재 trusted-source/DuckDB worker 설정의 실제 probe. extension auto install/load·unsigned 허용 없이 지원 여부를 기록한다. 현재 결정은 Stored 검증 후 bounded extraction. 작은 probe 시간은 대용량 성능 PASS 근거가 아니다. | D/R, Q 검토 |
| T-P26-024 | ZIP entry 경로·링크·alias 공격 | archive adversarial unit. `../`, absolute/drive/UNC, backslash, NUL, dot/empty segment, Windows ADS/reserved/trailing-dot-space aliases, Unicode/casefold 충돌, symlink/hardlink/reparse 후보, duplicate workspace/payload를 거부한다. staging 경계 밖 생성 0. | R, Q |
| T-P26-025 | entry/manifest/total cap, ZIP64/truncated header/overlap/encryption/unsupported compression | bounded parser adversarial tests. 4096 entries,16MiB manifest,64GiB entry,128GiB total 및 configured/free-space 작은 한도를 off-by-one까지 검사한다. overflow/forged lengths/duplicate central/local names·payload mismatch 거부, panic/무제한 allocation 없음. | R, Q |
| T-P26-026 | dangling/malformed/cross-kind refs, unreferenced payload, invalid snapshot schema | graph+archive+native open. 실행/네트워크/위험 링크/임의 경로를 열지 않고 거부한다. snapshot schema/count와 manifest의 불일치가 발견된다. source 접근은 기존 trusted format/read-only 경로를 통과한다. | R/D, Q |
| T-P26-027 | staged source/result 수명과 디스크 예산 | read-audit + storage tests. old workspace+archive+extraction+snapshots 동시 사용량을 budget에 반영한다. close/replacement/cancel/failure 뒤 참조된 파일만 유지하고 last owner 후 회수한다. foreign directory는 cleanup하지 않는다. | R/D, Q |

## HTML — 오프라인·기능·공유 범위

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-028 | 6종 chart와 sheet layout/title/settings | 실제 HTML 파일 `file://` offline browser, network 차단. ECharts/custom renderItem/formatter가 모두 동작하고 앱 golden의 bins/groups/coords·표시 옵션과 일치한다. CDN/module fetch 0, app IPC 0, console error 0. | R, Q |
| T-P26-029 | tooltip/rectangle zoom/Shift pan/reset/current vs whole export | offline browser actual pointer. 같은 included data로 동작한다. current extent와 whole included extent를 구분하며 reset은 포함 범위로 돌아간다. Rust detail/group 재조회 불가와 sample/aggregation 한계가 명확하다. | R/U, Q |
| T-P26-030 | counts/provenance/timestamps·source descriptions와 share selection | export preview + offline inspection. 실제 successful SQL A/기준 시점/내보내기 시각·유효/제외/표본·집계 정보를 표시한다. SQL/path/label 선택 해제 후 payload·HTML source에도 빠져야 한다. 필요한 chart 열과 선택된 공유 범위를 미리 확인한다. | R/U, Q |
| T-P26-031 | HTML/script injection, hostile Unicode/labels/SQL/paths | independent malicious fixture + browser sentinel. `</script>`, `<img onerror>`, quotes/backticks, U+2028/2029, JS-looking numbers가 text로만 표시되고 script/network 실행·DOM injection 0. tooltip formatter escaping을 함께 검사한다. | R, Q |
| T-P26-032 | HTML export save/cancel/failure and data-at-start | transaction+native. notebook save와 같은 capture ownership 및 existing-target 보호, bounded payload cap 적용. export 중 rerun/zoom/card delete로 혼합 데이터가 생기지 않는다. | R/D/U, Q |

## Jupyter — 두 모드와 계산 재현

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-033 | ZIP 구성과 unexecuted notebook | JSON/schema/zip inspection. `analysis.ipynb`, relative `data/`, exact version requirements와 README 준비/실행 절차가 있다. 모든 code cell execution_count=null, outputs=[]; 앱에서 실행한 듯한 이력 없음. absolute app temp paths/동봉 안 된 로컬 경로에 의존하지 않는다. | R, Q |
| T-P26-034 | 현재 결과부터 분석 mode, 원본 없음 | 새 Python env, package install 후 nbclient 전체 실행. typed Parquet를 읽고 선택 block/SQL view의 row·column order/type/null을 동일하게 유지한다. additional filter/chart edit 후 재실행으로 결과 변경을 확인한다. | R/D, Q |
| T-P26-035 | 원본부터 재실행 mode, original CSV/Parquet 혼합 | 새 Python env. saved CSV settings, aliases/column modes와 실제 실행 SQL A로 같은 결과를 만든다. draft B를 자동 실행하지 않는다. SQL 변경→전체 재실행으로 의도한 값 변화, inputs readonly/hash 그대로다. 원본 포함 불가 시 export 전 명확한 diagnostic. | R/D, Q |
| T-P26-036 | 산점도·선·histogram·box·violin·bar mapping | Python numeric golden vs Rust/app chart data. filter/aggregate/log/log10/log1p domains, UTC time buckets, fixed/count/auto bin edges/final-right-inclusive, normalization, exact/app-sampled quantile interpolation/IQR/outliers/KDE bandwidth/grid, sparse/group sampling/order를 명시 계산한다. Plotly default histogram/violin statistics에 맡겨 결과를 바꾸지 않는다. | R/D, Q |
| T-P26-037 | selection/fixed/follow/zoom/export scope와 precision boundary | Python integration. source/column ordinal mapping, saved result vs rerun 구분과 scope/counters가 app과 동일하다. unsupported setting/type가 있으면 export 전 알리고 조용히 생략하지 않는다. | R/U/D, Q |
| T-P26-038 | generated Python/Markdown/path/SQL injection | static generation + fresh env sentinel. untrusted name/path/string이 code string 문맥을 탈출하지 않고 파일/네트워크 실행 0. SQL은 기존 permitted execution 범위를 유지하고 사용자 편집 셀을 export 당시 실행하지 않는다. output data 경로는 bundle 안의 안전한 상대 경로다. | R, Q |

## 전체 흐름·자원·회귀

| ID | 완료 조건·입력 | 계층·기대값 | 담당 |
| --- | --- | --- | --- |
| T-P26-039 | 아래 E2E 하나의 분석의 전체 수명 | 실제 Tauri→OS 종료→새 process→offline HTML→fresh Jupyter. 각 checkpoint의 golden rows/types/IDs/provenance/chart calculations 동일. 서로 다른 독립 mock 성공들을 합쳐 이 전체 흐름 PASS라고 하지 않는다. | Root 실행, Q 독립 검토 |
| T-P26-040 | 1M·10M행/1GiB급 입력 save/open/export, 취소와 반복 close | native release 성능+메모리+IO audit. streamed IO <=1MiB, adaptive typed batch <=8MiB, manifest<=16MiB, query/temp/cache 실제 cap 유지. baseline 대비 archive/staging IO 경로 추가 RSS <=256MiB를 초기 gate로 하며 초과 시 원인·상한 재설계와 Root 승인 없이는 PASS하지 않는다. 시간·peak RSS·peak temp·bytes read/write·cancel latency 전부 측정한다. | R/D 계측, Q 검토 |
| T-P26-041 | three viewport interaction/geometry/visual | Playwright 1440x900,1024x768,800x600. 새 메뉴/modal/progress/error/relink/share disclosure의 keyboard/focus/overflow/복귀 검사. screenshot을 Q가 실제 이미지로 열어 검토. 페이지 예상외 overflow와 control overlap 없음. | U unit, Q E2E/visual |
| T-P26-042 | native dialog/save/open/close/file association와 DPI | 실제 draft Tauri. Open/Save as/Locate picker·overwrite·cancel·close guard 정상. `.dvnb` startup path/OS double-click route를 검증하고 실제 association은 설치된 등록 상태에서 확인해야 PASS다. browser mock/직접 IPC는 OS route의 대체가 아니다. | Root/platform, Q 독립 |
| T-P26-043 | 정적·전체 regression·draft build 및 문서 | Rust fmt/clippy/관련+전체 tests; frontend format/lint/typecheck/관련+전체 tests; 공통 전체 E2E; 마지막 draft release/필요한 installer build. 이전 Phase의 알려진 skip/ignored는 근거와 함께 분리한다. 새 skip/경고숨김/기준완화 없음. 사용자 가이드/설계/제한/실행 파일 path·hash를 최종 기록. | 구현 owner+Root, Q 독립 |

## Fixture와 oracle

Q가 후속으로 배정받으면 `fixtures/phase-26/`에 bounded generator와 작은 golden을 만든다.
대용량 payload, hostile archive, screenshot/raw JSON, virtual env는 `.tmp/phase-26/`에 생성한다.
정식 승격 없이 새 테스트 screenshot·중간 JSON을 Git에 넣지 않는다.

1. `commerce-notebook`: 작은 customers/orders/order_items CSV·Parquet, Korean·space 경로,
   같은 source를 쓰는 여러 카드, 두 SQL 탭/두 시트, 6종 차트. query A는 결정적인
   ordered output, B는 다른 marker/집계로 A와 혼동이 즉시 드러난다.
2. `typed-boundary`: int64 min/max, uint64 max, 2^53 주변 인접값, decimal128(38,18) 및
   음수/scale trailing zeros, timestamp(ns)와 tz metadata(UTC/Asia/Seoul), date/time/duration,
   NULL/empty/text quote/newline, NaN/Inf(기존 chart 제외 의미), 중복·빈 컬럼명/동률 행.
   raw Arrow arrays와 schema metadata를 oracle로 두고 UI 표시 문자열은 별도로 비교한다.
3. `chart-fidelity`: 원본 rare point/one-row group, >20,000 scatter, 2,048 초과 분포 그룹,
   양쪽 outlier, >32 categories, fixed-width 마지막경계, -1/0/음수 log domain, time bucket,
   group filter·count/sum/mean·line aggregation. 기존 phase24/25 precision/fidelity fixture와
   golden 생성기를 재사용하되 새 notebook roundtrip을 추가한다.
4. `source-variants`: exact copy 이동, size-only/mtime-only mismatch, same-size/mtime 보존
   content mutation, delete/rename/type-change/duplicate-column schema, unapproved format.
5. `archive-adversarial`: 위 T024–026의 최소 ZIP bytes와 manifest. 거대 logical lengths는
   sparse header/작은 payload로 검사하고 실제 128GiB allocation을 만들지 않는다.
6. `scale`: 기존 phase25 1,000,257행 typed SQL-selection input 재사용 + 스트리밍 10M행
   source와 >=1GiB original을 별도 생성. source hashes와 생성기 버전을 기록한다.

각 비교는 row count만 맞추지 않는다. ordered values+typed schema digest, result SQL/bindings,
selection projection/order, chart calculation payload, exported data disclosure를 각각 oracle로 둔다.
float 좌표/KDE는 기존 Rust 결정론과 독립 Python 계산의 오차를 사전 명시한다. 계수/행 수/bin
membership/정수/decimal/timestamp는 정확 일치, finite float 계산은 abs<=1e-10 또는
rel<=1e-9(큰 좌표는 앱과 같은 원점 차감 후)로 비교한다. 불일치는 설명 없이 허용하지 않는다.

## 필수 통합 시나리오 T-P26-039

1. 새 분석에서 서로 다른 경로의 CSV·Parquet를 열고 비기본 CSV 읽기 설정/aliases/column mode를
   적용한다. 파일 filter/sort와 열 순서를 바꾼다.
2. 이름 있는 SQL 탭에서 A를 실행, success result를 확인한 뒤 editor에 B를 작성한다.
   A 결과에 filter/sort를 적용하고 선택 블록과 pinned-result card, follow-tab card를 만든다.
3. 두 이름 있는 시트에 6종 차트를 배치·resize·title 변경하고 일부 log/bin/KDE/aggregation
   settings와 zoom을 바꾼다. checkpoint 모델·typed rows·chart data를 캡처한다.
4. `매출분석.dvnb`를 일부 외부 참조로 저장한다. 저장 완료 뒤 정상 앱 종료가 아니라
   실제 process 종료를 확인하고 새 process로 열어 캐시 독립성과 A/B 분리를 확인한다.
5. 외부 원본을 테스트 전용 이동 경로로 옮겨 missing 상태를 만든다. included result/block을
   확인한 뒤 Locate로 연결하고 IDs/aliases/card 연결과 데이터 일치를 확인한다.
6. source를 동봉하여 Save as, 원래 source 경로를 사용 불가하게 한 뒤 notebook만 다른
   경로로 복사해 새 process에서 연다. shared source payload는 하나인지 검사한다.
7. 시트 HTML을 current/whole included view로 내보내 실제 offline browser에서 포인터 hover,
   drag zoom/pan/reset 및 disclosure를 확인한다. 원본 전체 detail 탐색을 약속하지 않는다.
8. 두 Jupyter mode bundle을 각각 새 안내 환경에서 압축 해제하고 설치 후 모든 셀을 실행한다.
   typed rows/SQL A/chart golden 비교 후 SQL과 차트 설정을 바꾸어 전체 재실행한다.
9. 마지막 source hashes, persistent graph와 old/new runtime mapping, 저장/공유 data scope,
   provenance/calculation 조건과 결과를 하나의 추적 기록으로 대조한다.

## UI·native 증거와 환경

UI 변경의 component 테스트는 empty/loading/progress/cancel/error/populated/dirty/conflict와
focus를 포함한다. 메뉴 및 modal은 Tab/Shift+Tab/Esc/Enter로 조작하고 modal을 닫으면 원래
control로 focus가 돌아가야 한다. Ctrl+S는 SQL editor에서도 동작하며 repeated save는 중첩
dialog/duplicate commit을 만들지 않는다.

세 viewport에서 notebook 메뉴, save source/include 목록, restore missing/changed panel,
export privacy/scope panel, operation progress/error/unsaved prompt를 촬영한다. Q는 실제
이미지를 열어 정보 계층·잘림·겹침·긴 경로·긴 이름·고대비 상태를 검토한다. DOM geometry는
새 control/container scrollWidth<=clientWidth, 버튼/label clip 없음, modal bounds가 viewport
안에 있음, focus visibility와 기존 grid header/cell <=1px·selection<=2px 정렬을 검사한다.
file 목록과 intentional grid/modal body scroll은 selector+이유를 명시한 경우만 예외다.

native 증거에는 draft EXE 경로/해시/버전, 실제 dialog/close/association 입력 방법, PID 종료,
새 PID restore, trusted Rust IPC의 row/type 값이 필요하다. OS 입력 자동화 불가 시 사람의
구체적 smoke 확인을 받고 그 전까지 BLOCKED로 남긴다. Phase25의 사람 확인은 새 `.dvnb`
기능의 근거로 재사용하지 않는다. 설치/association을 위해 새 권한이 필요하면 Root만 판단한다.

HTML은 실제 로컬 파일을 외부 네트워크 차단 상태로 열고 request log를 확인한다. Jupyter는
기존 사용자 환경에 우연히 설치된 package에 의존하지 않는 새 venv에서 README의 순서대로
실행한다. 검증용 Python packages는 앱의 native runtime 의존성 추가를 뜻하지 않는다.
실행한 정확한 Python/package 버전, pip install/nbclient 결과와 수정 후 재실행을 기록한다.

성능 검증은 CPU/메모리/디스크/Windows 버전·warm/cold 조건, 기존 Viewer/worker baseline을
명시한다. operation 시작/ready/commit/cancel times, process tree peak RSS, managed temp peak,
read/write bytes, release 후 disk/handles를 수집한다. archive IO의 추가 RSS 초기 gate는256MiB,
취소 응답은 정상 디스크에서 요청 후2초 이내 terminal 또는 현재 OS write 완료 후다. OS 자체
stall은 별도 환경 BLOCKED 근거가 필요하다. source 크기와 card 수를 각각 늘려 무제한 cell
배열/원본 중복 저장/카드마다 full rescan이 없는지 검증한다. wall-clock 측정값 자체는 추측으로
PASS하지 않고 병목을 분석하여 개선한 뒤 최종 값을 남긴다.

## 구현 전에 해소할 설계 위험

1. frontend capture만으로 backend 수명이 고정되지 않는다. begin-capture/lease 원자 경계를
   먼저 확정해야 한다. 특히 카드 삭제가 pinned/block 마지막 owner를 해제할 수 있다.
2. metadata 크기/mtime은 내용 검증이 아니다. 동일 metadata 변조·파일 교체를 검출할
   hash/OS identity/쓰기 중 안정성 전략이 필요하다. hash 동안 취소/교체도 검증한다.
3. orphan result/block provenance와 외부 source의 영구 descriptor가 없는 모델은 SQL 탭·파일
   닫기 후 다시 열리는 작업을 재현하지 못한다. closed dependencies도 명시적으로 저장한다.
4. private extraction에는 기존 workspace가 살아 있는 동안 양쪽 staging이 공존한다.
   archive 크기만 보고 free-space 확인하면 부족하다. rollback과 마지막 lease 정리가 필요하다.
5. 함수가 있는 ECharts options는 JSON으로 저장하면 사라진다. 같은 pure builder/custom
   renderers를 offline bundle로 재사용하고 hostile payload로 escaping을 검증해야 한다.
6. app-vs-Plotly의 default quantile/bin/KDE/sample 차이는 시각 유사성만으로 승인하지 않는다.
   명시 계산+numeric golden이 먼저다. 재현 불가 항목은 export 전에 사용자에게 보인다.
7. `.dvnb` association 설치/등록과 native save/open은 browser와 별도 gate다. 기존 권한으로
   못 하는 실제 등록은 Root가 승인을 판단하며 검증 전에 PASS라고 기록하지 않는다.

이 계획은 사전 설계이며 테스트가 실행됐다는 기록이 아니다. Root가 계약과 테스트 계획을
검토한 뒤 구현을 시작하고 통합 기록을 작성하면 Q가 별도 독립 검증 모드로 돌아온다.
