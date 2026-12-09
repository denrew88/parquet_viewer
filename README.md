# Data Viewer

Data Viewer는 CSV와 Parquet 파일을 탐색하고 분석하는 Windows용 데스크톱 프로그램이다. 대용량 파일을 표로 살펴보고, 필요한 셀이나 행을 Excel로 복사할 수 있다. 여러 파일을 SQL로 함께 조회하고, 파일·쿼리 결과·선택한 셀 범위를 차트로 비교할 수 있다.

[**Windows용 Data Viewer 다운로드**](https://github.com/denrew88/parquet_viewer/releases/latest) · [**사용 설명서**](docs/USER_GUIDE.md) · [v0.25.0 변경 사항](#v0250에서-달라진-점)

## 시작하기

1. [GitHub Releases](https://github.com/denrew88/parquet_viewer/releases/latest)의 **Assets**에서 `data-viewer.exe`를 내려받아 실행한다.
2. **Open file**로 파일을 선택하거나 창에 끌어다 놓는다. 여러 파일을 열면 탭을 통해 전환할 수 있다.
3. **Data**에서 값을 보고, **Schema**에서 컬럼 타입을, **Metadata**에서 파일 정보를 확인한다.

열 제목에서 정렬과 필터를 적용하고 **Find**로 원하는 값을 찾을 수 있다. 셀 범위를 드래그하여 선택한 뒤 `Ctrl+C`를 누르면 Excel에 붙여넣을 수 있다. 행 번호나 열 제목을 클릭하면 행이나 열 전체를 선택한다.

## SQL로 조회하고 결과 저장하기

이 예제에서는 [샘플 orders.csv](fixtures/phase-22/sales/orders.csv)를 사용한다. GitHub 파일 화면에서 **Raw**를 선택하여 `orders.csv`로 저장한다.

1. 앱에서 `orders.csv`를 열고 오른쪽 위 **SQL** 탭으로 전환한다.
2. 왼쪽 **Tables**에 별칭이 `orders`로 표시되는지 확인하고, 아래 쿼리를 붙여 넣은 뒤 **Run**을 누른다.

   ```sql
   SELECT "주문 번호", "결제 금액"
   FROM orders
   ORDER BY "주문 번호"
   LIMIT 5;
   ```

3. **Results**에서 결과를 검색하거나 열 제목에서 정렬과 필터를 적용한다.
4. **Export results**에서 CSV, TSV, Parquet 또는 클립보드를 선택한다. 필터나 정렬을 적용한 경우 **Current view**는 화면에 적용된 범위와 순서를 반영하며, **Whole result**는 쿼리가 반환한 전체 결과를 내보낸다.

여러 CSV·Parquet 파일을 열면 **Tables**에 표시된 별칭으로 `JOIN`할 수 있다. **Explain**은 실행 계획을 표시하고, **Analyze**는 쿼리를 실행하여 연산별 시간을 표시한다. SQL 조회 조건은 파일 탭의 필터와 별도로 `WHERE` 절에 지정한다.

![SQL 결과 그리드와 현재 보기·전체 결과 내보내기 메뉴](docs/images/sql-results-export.png)

## 파일과 SQL 결과를 차트로 비교하기

이 절의 차트 기능은 v0.24.0부터 제공한다.

**Charts**에서 여러 Sheet를 만들고 한 Sheet에 파일과 SQL 결과를 함께 배치할 수 있다. 산점도, 바이올린, 히스토그램, 박스 플롯, 시계열, 가로 막대를 지원한다.

파일이나 SQL 결과에서 일부 범위만 그리려면 셀을 선택한 뒤 우클릭 메뉴에서 **Create chart from selection**을 선택한다. 선택 당시의 행과 열을 차트에 보존한다. SQL 결과 전체를 **Send to chart**로 보내면 해당 SQL 탭의 다음 성공 결과를 차트에서 이어서 볼 수 있다. [차트 사용 방법](docs/USER_GUIDE.md#여러-데이터-소스를-차트로-비교하기)

## 지원하는 파일

| 형식 | 열어서 할 수 있는 일 |
| --- | --- |
| **CSV** | UTF-8 파일의 표 보기와 SQL 조회를 지원한다. 읽기 설정에서 헤더와 컬럼 타입을 지정하고 적용 전에 미리 볼 수 있다. |
| **Parquet** | 컬럼 타입 확인, 메타데이터 보기, SQL 조회를 지원한다. Decimal과 타임스탬프의 정밀도를 보존한다. |
| **OEF H5 v3** | 해당 구조의 `.h5`, `.hdf5` 파일을 표로 표시한다. |

SQL 입력은 CSV와 Parquet를 지원한다. 원본 파일은 읽기 전용으로 열며, 기존 출력 파일은 Windows 저장 대화상자에서 덮어쓰기를 승인한 경우 교체한다. 열린 원본과 쿼리에 사용한 원본은 보호한다.

## v0.25.0에서 달라진 점

- **Data·SQL·Charts 작업 공간** 사이를 오가며 열린 파일, 쿼리와 차트 상태를 유지한다. **Files**와 원본 참조 패널로 작업에 연결된 데이터를 확인할 수 있다.
- **Shift·Ctrl로 여러 열 제목을 선택**하여 차트를 만들 수 있다. 큰 SQL 선택 범위는 셀을 한꺼번에 메모리에 복사하지 않고 참조한다.
- SQL에서 **원본 전체 탐색과 세 칸 너비 조절**을 지원하고 결과의 100만 행 고정 제한을 없앴다. 결과 그리드의 Ctrl+A와 SQL 탭 제목 직접 편집도 지원한다.
- 차트의 **희소값·작은 그룹 표현과 확대 상세 조회**를 개선했다. 선택 범위의 원본 값 미리보기, 카드 선택, Delete와 우클릭 메뉴를 제공한다.
- **Settings를 종류별로 개편**하고 CSV 캐시와 SQL 임시 폴더를 탐색기로 여는 버튼을 추가했다.

## v0.24.0에서 달라진 점

- 한 창에서 여러 SQL 탭을 열고 탭별 쿼리와 마지막 성공 결과를 유지한다.
- 독립 Charts 작업 공간에서 여러 Sheet를 열고, 파일과 SQL 결과를 각각 연결한 차트를 배치할 수 있다.
- SQL 탭의 최신 성공 결과를 따라가거나, 이전 실행 결과와 선택한 셀 범위를 고정할 수 있다.
- 차트별 로그 척도, 히스토그램 구간 수와 폭, 바이올린 밀도 곡선의 대역폭을 조정할 수 있다.

[릴리스 검증 및 측정 기록](artifacts/phase-24/50-integration.md)
