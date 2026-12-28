# 검토 결과

| 작업 | 통과 기준 | 비교한 파일 | 결과 |
| --- | --- | --- | --- |
| 1 | sample/input-1.txt의 설명과 내용이 같다 | normalized/input-1.txt | 맞음 |
| 2 | 입력한 장면에 맞는 카드 1장이다 | cards/input-1.json | 맞음 |
| 2 | 제목·출처·링크가 목록의 ref-01과 같다 | cards/input-1.json과 prototype/app.html의 ref-01 | 맞음 |

| 3 | 원본 이름이 카드 제목과 글자까지 같다 | work/step-3.json과 cards/input-1.json의 제목 | 맞음 |
| 3 | 새로 지은 이름이 없다 | work/step-3.json과 cards/input-1.json | 맞음 |

| 4 | 입력한 설명이 한 화면에 보인다 | app/index.html과 sample/input-1.txt | 맞음 |
| 4 | 제목·출처·링크·태그·메모·원본 이름이 step-3.json과 같다 | app/index.html과 work/step-3.json | 맞음 |
| 4 | 외부 라이브러리가 없다 | app/index.html | 맞음 |
