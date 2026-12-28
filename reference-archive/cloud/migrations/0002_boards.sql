-- 나만 보는 보드. board_rev는 보드가 바뀔 때마다 1씩 커져서, 바뀐 것이 없으면 Mac 앱이 다시 받지 않는다
ALTER TABLE users ADD COLUMN board_rev INTEGER NOT NULL DEFAULT 0;
CREATE TABLE boards (id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE (user, name));
-- created는 순서를 지키려고 1,000분의 1밀리초로 적는다
CREATE TABLE board_items (board TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, kind TEXT NOT NULL, video TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL, poster TEXT, created INTEGER NOT NULL, PRIMARY KEY (board, kind, video)) WITHOUT ROWID;
