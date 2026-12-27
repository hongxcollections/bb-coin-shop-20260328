import {execSync} from 'node:child_process';
const run=c=>execSync(c,{stdio:'inherit'});
run('git config user.name github-actions && git config user.email github-actions@github.com');
run('git fetch origin main uat');
run('git checkout -B main origin/main');
run('git checkout origin/uat -- client/src/data research .github/workflows/market-index-audit.yml server/marketIndexRecords.ts');
run('git add -A');
try{run('git diff --cached --quiet');console.log('main already synced')}catch{run('git commit -m "audit: sync market index seed and log from uat [skip ci]"');run('git push origin main')}
run('git checkout -B uat origin/uat');
