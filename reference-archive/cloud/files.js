// 웹으로 내보내는 파일의 전부. 여기 없는 파일은 아무도 볼 수 없다.
// 왼쪽은 주소, 오른쪽은 이 폴더의 파일. public과 lib/shared의 것은 Mac 앱과 함께 쓴다.
const page = (n) => [n + '.html', `cloud/public/${n}.html`];
export const FILES = Object.fromEntries([
  ...['index', 'app', 'mac', 'join', 'admin', 'terms', 'privacy'].map(page),
  ['demo.html', 'cloud/public/app.html'], // 체험판은 같은 화면을 쓴다
  ...['site.css', 'site.js', 'app.js', 'admin.js', 'demo.js', 'demo-data.js'].map((n) => [n, 'cloud/public/' + n]),
  ...['ui.js', 'tour.js', 'moments.js', 'social.js', 'style.css', 'logo.svg'].map((n) => [n, 'public/' + n]),
  ...['search.js', 'lexicon.js', 'link.js'].map((n) => [n, 'lib/shared/' + n]),
]);
