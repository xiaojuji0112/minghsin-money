# Minghsin Money

餐費、零用金與布告欄管理網頁：一般人免登入查看，只有管理員登入後可以修改。

- 餐費管理：餘額、月表（管理員可點格修改）、快速記帳
- 零用金管理：每人分開的請領清單（日期、明細、金額、證明已給、已請款勾選）
- 布告欄：管理員發布公告
- 網頁：GitHub Pages（index.html / style.css / app.js）
- 後端：Cloudflare Worker + D1（backend/worker.js、backend/schema.sql）
- 餐費餘額一律由交易明細加總計算，不直接儲存餘額數字；正數＝儲值，負數＝扣餐費
