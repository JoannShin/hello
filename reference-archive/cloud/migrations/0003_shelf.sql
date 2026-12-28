-- 서랍은 내가 모은 영상 전부(shelf)이고, 보드는 그 안의 묶음, 담은 장면(drawer)은 그 영상의 한 순간이다
CREATE TABLE shelf (user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, video TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL, poster TEXT, created INTEGER NOT NULL, PRIMARY KEY (user, kind, video)) WITHOUT ROWID;
INSERT OR IGNORE INTO shelf SELECT boards.user, kind, video, title, source, poster, board_items.created FROM board_items JOIN boards ON boards.id = board_items.board;
INSERT OR IGNORE INTO shelf SELECT user, kind, video, COALESCE(json_extract(scene, '$.title'), '제목 없음'), COALESCE(json_extract(scene, '$.source'), ''), json_extract(scene, '$.poster'), created * 1000 FROM drawer;
UPDATE users SET board_rev = board_rev + 1;
