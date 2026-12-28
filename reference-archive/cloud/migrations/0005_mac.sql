-- 사용자가 고른 폴더의 영상 정보. 영상은 Mac에만 있고 제목, 장면 시간과 키워드, 작은 대표 사진만 둔다
CREATE TABLE mac_videos (user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, title TEXT NOT NULL, duration REAL, scenes TEXT NOT NULL, boards TEXT NOT NULL, photo TEXT, created INTEGER NOT NULL, PRIMARY KEY (user, id));
