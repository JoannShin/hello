// 처음 켰을 때 들어 있는 자료.
// 앞의 세 영상은 기존 시제품(prototype/app.html)의 실제 링크 장면을 그대로 옮겼다. 가상 12건은 넣지 않았다.
// 마지막 영상은 생각노트의 '참고 시간'이라 모두 '확인 전'이다.
const yt = (id) => ({ kind: 'youtube', videoId: id, link: 'https://www.youtube.com/watch?v=' + id });
const s = (start, tags, mood, memo, confirmed = true) => ({ start, end: null, tags, mood, memo, by: confirmed ? 'person' : 'draft', confirmed });

module.exports = [
  {
    ...yt('TvIBzS0KHGY'), title: '[에어비앤비] 2026 브랜딩 캠페인 광고 영상 1', source: '광고로 보는 브랜드와 브랜딩',
    scenes: [
      s(1, ['핸드폰', '스마트폰', '일정', '나뭇잎', '초록'], '여유', '초록 나뭇잎을 배경으로 핸드폰 화면을 넘기는 장면'),
      s(5, ['해먹', '휴식', '나무', '테라스', '자연'], '평온', '나무에 둘러싸인 테라스에서 해먹에 기대어 쉬는 장면'),
    ],
  },
  {
    ...yt('rFexfb3aZqE'), title: '[비마트] 2026 브랜딩 캠페인 광고 영상 - 라면 국물 편', source: '광고로 보는 브랜드와 브랜딩',
    scenes: [
      s(1, ['찬장', '선반', '식재료', '인물', '시점샷'], '일상', '찬장 안쪽에서 문을 연 인물을 바라보는 구도'),
      s(10, ['초능력', '식탁', '파우치', '실내', '코믹'], '유쾌', '식탁에 앉은 인물이 식품 파우치를 들고 바라보는 장면'),
    ],
  },
  {
    ...yt('Tsbx2QJn6m8'), title: 'The Empowered, TUCSON | Performance 편', source: '현대자동차 (hyundai korea)',
    scenes: [
      s(8, ['SF', '사막', '모래먼지', '항공샷', '추격'], '웅장', '사막에서 모래먼지를 일으키며 달리는 차량들을 위에서 내려다본 장면'),
      s(16, ['자동차', '협곡', '주행', '후면샷', '질주'], '강렬', '좁은 협곡 사이를 달리는 자동차를 뒤에서 따라가는 장면'),
    ],
  },
  {
    ...yt('YVHoHgc5bu8'), title: 'Cordless Vacuum | Meet Shark® PowerDetect™ Clean & Empty Cordless Stick Vacuum & Auto-Empty System', source: 'Shark Home',
    scenes: [
      s(1, ['강아지', '청소기', '집'], '일상', '', false),
      s(4, ['탑샷', '청소기', '바닥'], '깔끔함', '바로 위에서 내려다본 바닥', false),
      s(13, ['탑샷', '청소기', '바닥'], '깔끔함', '바로 위에서 내려다본 바닥', false),
      s(16, ['강아지', '청소기', '집'], '일상', '', false),
      s(22, ['강아지', '청소기', '집'], '일상', '강아지가 뒤쪽에 작게 보임', false),
      s(25, ['기계', '청소기', '클로즈업'], '깔끔함', '기계 부분을 가까이 찍은 장면', false),
    ],
  },
];
