const fs = require('fs');
const path = require('path');

const files = fs.readdirSync('dist/assets').filter(f => f.endsWith('.js'));
const patterns = [
  '||"M\u1ee5c T\u1ef1 Th\u00eam"',
  '||"Custom Items"',
  'groupNameVi:"Thanh \u0110i\u1ec1u H\u01b0\u1edbng"',
  'groupNameEn:"Navigation Bar"',
  'groupNameVi:"H\u00e0ng L\u1ed1i T\u1eaft"',
  'groupNameEn:"Quick Shortcuts"',
  'groupNameVi:"Tab Ng\u00e0nh H\u00e0ng"',
  'groupNameEn:"Category Tabs"',
  'groupNameVi:"Thanh S\u1eafp X\u1ebfp"',
  'groupNameEn:"Sorting Bar"',
];

let totalHits = 0;
for (const file of files) {
  const content = fs.readFileSync(path.join('dist/assets', file), 'utf8');
  for (const p of patterns) {
    if (content.includes(p)) {
      console.log('HIT:', p, 'in', file);
      totalHits++;
    }
  }
}

console.log('=== GATE 5 BUNDLE SCAN RESULTS ===');
console.log('Total pattern hits in dist/assets:', totalHits);
if (totalHits === 0) {
  console.log('PASSED: 10/10 patterns = 0 hits in bundle!');
  process.exit(0);
} else {
  console.log('FAILED: Found hardcoded patterns in bundle!');
  process.exit(1);
}
