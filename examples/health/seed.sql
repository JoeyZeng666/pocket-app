INSERT INTO measurements(day, weight, fat, photo) VALUES
  (date('now','localtime','-28 days'), 62.8, 24.7, 'asset/track.jpg'),
  (date('now','localtime','-21 days'), 62.4, 24.5, NULL),
  (date('now','localtime','-14 days'), 62.6, 24.6, 'asset/park.jpg'),
  (date('now','localtime','-7 days'), 62.1, 24.2, NULL),
  (date('now','localtime','-1 day'), 61.8, 24.1, 'asset/coast.jpg');
