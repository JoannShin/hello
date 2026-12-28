# 작업 목록: sample/input-1.txt → 결과 화면

| 번호 | 작업 | 입력 | 출력 | 통과 기준 | 담당 | 스킬 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 입력 읽기·정규화 | sample/input-1.txt ("비 오는 골목, 네온 반사") | normalized/input-1.txt | sample/input-1.txt의 설명과 내용이 같다 | 개발 담당 | 없음 |
| 2 | 레퍼런스 카드 1장 생성 | normalized/input-1.txt와 prototype/app.html의 레퍼런스 목록 | cards/input-1.json | 입력한 장면에 맞는 카드 1장이고, 제목·출처·링크가 목록의 ref-01과 같다 | 개발 담당 | 없음 |
| 3 | 카드 내용을 옮기면서 AI 제안 파일·폴더 이름을 빼고, 원본 이름 항목에 영상 제목을 그대로 넣기 | cards/input-1.json | work/step-3.json | 원본 이름이 카드 제목과 글자까지 같고, 새로 지은 이름이 없다 | 개발 담당 | 없음 |
| 4 | 결과 화면 조립 | sample/input-1.txt와 work/step-3.json | app/index.html | 입력한 설명, 제목·출처·링크·태그·메모, 원본 이름이 한 화면에 보이고 step-3.json과 같다. 외부 라이브러리가 없다 | 개발 담당 | 없음 |

카드 정확성 10건 측정(5건씩 두 묶음, 합계 9건 이상)은 Day 4에서 한다
