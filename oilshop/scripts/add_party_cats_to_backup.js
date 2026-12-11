const fs = require('fs');
const path = require('path');

const backupPath = path.resolve(__dirname, '../src/data/backup/categories.json');
const cats = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

const DEFAULT_CUSTOMER_CATEGORIES = [
  "Cash Customer",
  "Credit Customer",
  "Cash Customer (Jama)",
  "Credit Customer (Counter)",
  "Credit Customer Max",
  "Credit Customer (Haji Gul)",
  "Credit Customer (Makkah)",
  "Credit Customer (Radbook)"
];

const DEFAULT_VENDOR_CATEGORIES = [
  "General Supplier",
  "Oil Companies",
  "Spare Parts / Filters",
  "Local Distributors",
  "Import Suppliers",
  "Cash Vendor",
  "Credit Vendor"
];

// Check if customer/vendor categories already exist
const hasCustomer = cats.some(c => c.categoryType === 'CUSTOMER');
const hasVendor = cats.some(c => c.categoryType === 'VENDOR');

if (!hasCustomer) {
  DEFAULT_CUSTOMER_CATEGORIES.forEach((name, i) => {
    cats.push({
      _id: `backup_customer_cat_${i}`,
      name,
      type: "customer",
      categoryType: "CUSTOMER",
      parentId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  });
  console.log(`Added ${DEFAULT_CUSTOMER_CATEGORIES.length} customer categories.`);
}

if (!hasVendor) {
  DEFAULT_VENDOR_CATEGORIES.forEach((name, i) => {
    cats.push({
      _id: `backup_vendor_cat_${i}`,
      name,
      type: "vendor",
      categoryType: "VENDOR",
      parentId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  });
  console.log(`Added ${DEFAULT_VENDOR_CATEGORIES.length} vendor categories.`);
}

fs.writeFileSync(backupPath, JSON.stringify(cats, null, 2));
console.log('Total categories now:', cats.length);
console.log('Types:', cats.reduce((acc, c) => {
  acc[c.categoryType] = (acc[c.categoryType] || 0) + 1;
  return acc;
}, {}));
