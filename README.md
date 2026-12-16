# Minghsin Money 餐費剩餘

餐費餘額查詢網頁：一般人免登入看餘額與明細，只有管理員登入後可以修改。

- 網頁：GitHub Pages（index.html / style.css / app.js）
- 後端：Cloudflare Worker + D1（backend/worker.js、backend/schema.sql）
- 餘額一律由交易明細加總計算，不直接儲存餘額數字
- 正數＝儲值，負數＝扣餐費
