const fs = require('fs');
const path = require('path');

const backupPath = path.resolve(__dirname, '../src/data/backup/categories.json');
const cats = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

console.log('Original categories.json count:', cats.length);
console.log('Original types distribution:', cats.reduce((acc, c) => {
  const t = c.type || 'NONE';
  acc[t] = (acc[t] || 0) + 1;
  return acc;
}, {}));

// Add categoryType to each category based on existing type
const updated = cats.map(c => {
  const t = (c.type || '').toLowerCase();
  let categoryType = 'ITEM';
  if (t === 'customer') categoryType = 'CUSTOMER';
  else if (t === 'vendor') categoryType = 'VENDOR';
  else categoryType = 'ITEM'; // main, sub, item
  return { ...c, categoryType };
});

fs.writeFileSync(backupPath, JSON.stringify(updated, null, 2));
console.log('\nUpdated categories.json with categoryType field.');
console.log('New types distribution:', updated.reduce((acc, c) => {
  acc[c.categoryType] = (acc[c.categoryType] || 0) + 1;
  return acc;
}, {}));
