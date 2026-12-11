const fs = require('fs');
const content = fs.readFileSync('D:/Alhadid traders/oilshop/src/components/erp/nav.ts', 'utf8');

const regex = /href:\s*["']([^"']+)["']/g;
const routes = new Set();
let match;
while ((match = regex.exec(content)) !== null) {
  if (match[1].startsWith('/')) {
    routes.add(match[1]);
  }
}

console.log('Total unique sidebar routes in nav.ts:', routes.size);
console.log(JSON.stringify(Array.from(routes), null, 2));
