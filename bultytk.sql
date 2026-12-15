DROP TABLE IF EXISTS items;

CREATE TABLE items (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100),
  quantity INTEGER
);

INSERT INTO items (name, quantity) VALUES 
('Ноутбук', 12), 
('Кеңсе қағазы', 45), 
('Пернетақта', 20),
('Тышқан', 30),
('Монитор', 15);