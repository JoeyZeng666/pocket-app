CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 150),
  body TEXT NOT NULL CHECK(length(body) <= 16000),
  attachment TEXT CHECK(attachment GLOB 'asset/?*'),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  updated TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
INSERT INTO notes(title,body,pinned) VALUES
('海边拍摄清单','日落前一小时到海岸。带上防风罩、备用电池和一张空白存储卡。',1),
('周末的书单','先读一本短篇集，记下喜欢的开头。',0),
('咖啡豆配方','中浅烘，15 克粉，225 克水。第一次注水 40 克，等 30 秒。',0);
