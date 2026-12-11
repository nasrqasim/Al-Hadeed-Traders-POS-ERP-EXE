import fs from 'fs';
import path from 'path';

const backupDir = path.join(process.cwd(), 'oilshop', 'src', 'data', 'backup');
console.log('Testing backup directory:', backupDir);

const files = ['parties.json', 'items.json', 'invoices.json', 'categories.json'];
for (const f of files) {
  const p = path.join(backupDir, f);
  if (fs.existsSync(p)) {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    console.log(`✅ [${f}] Loaded ${data.length} records.`);
    if (f === 'parties.json') {
      const customers = data.filter(d => (d.type || '').toLowerCase() === 'customer');
      const vendors = data.filter(d => (d.type || '').toLowerCase() === 'vendor' || (d.type || '').toLowerCase() === 'supplier');
      console.log(`   Customers: ${customers.length}, Vendors: ${vendors.length}`);
      console.log(`   Sample Customer: ${customers[1].name} (Balance: Rs. ${customers[1].balance})`);
    }
  } else {
    console.log(`❌ [${f}] NOT FOUND at ${p}`);
  }
}
