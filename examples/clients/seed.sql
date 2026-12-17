CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  contact TEXT NOT NULL CHECK(length(trim(contact))>0),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 99999999999)
) STRICT;
CREATE TABLE followups (
  id INTEGER PRIMARY KEY,
  client INTEGER NOT NULL REFERENCES clients(id),
  stage TEXT NOT NULL CHECK(stage IN ('洽谈中','已报价','已签约','暂缓')),
  body TEXT NOT NULL CHECK(length(trim(body))>0),
  due TEXT CHECK(date(due,'+0 days') IS due),
  attachment TEXT CHECK(attachment GLOB 'asset/?*'),
  created TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
CREATE INDEX followups_client ON followups(client,id);
CREATE VIEW pipeline AS
  SELECT c.*,coalesce(f.stage,'洽谈中') AS stage,f.body,f.due
  FROM clients c LEFT JOIN followups f ON f.id=(SELECT id FROM followups WHERE client=c.id ORDER BY id DESC LIMIT 1);
INSERT INTO clients(name,contact,cents) VALUES
 ('青叶咖啡','林女士 · hello@example.test',1280000), ('夜航书店','周先生 · books@example.test',690000), ('白石花房','陈女士 · flowers@example.test',450000);
INSERT INTO followups(client,stage,body,due) VALUES
 (1,'洽谈中','确定新品拍摄范围，准备两套分镜供选择。',date('now','localtime')),
 (2,'已报价','已发店铺视觉更新报价，周末确认。',date('now','localtime','+3 days')),
 (3,'已签约','已确认签约，安排下月第一周进场。',NULL);
