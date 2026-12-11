import bcrypt from 'bcryptjs';
import fs from 'fs';

const users = JSON.parse(fs.readFileSync('d:/Alhadid traders/oilshop/scripts/migration/backups/atlas_export_primary/users.json', 'utf8'));

console.log("=== USER ACCOUNTS IN MIGRATED DATABASE ===");
for (const u of users) {
  console.log(`- Username/Email: ${u.username || u.email || u.name}`);
  console.log(`  Role:           ${u.role}`);
  
  const testPasswords = ['admin123', 'admin', 'NajeebOil@Shop', '123456', 'superadmin', 'password', 'admin@123', 'SuperAdmin123', '12345678', 'najeeb', 'oilshop'];
  let matched = false;
  for (const pwd of testPasswords) {
    if (u.password && bcrypt.compareSync(pwd, u.password)) {
      console.log(`  MATCHED PASSWORD: ${pwd}`);
      matched = true;
    }
  }
  if (!matched) {
    console.log(`  Hash: ${u.password}`);
  }
  console.log("");
}
