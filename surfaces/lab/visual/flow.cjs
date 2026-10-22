// Visual check (r6 polish): walks the synthetic run at 1440x900 and 390x844, taps each wait, screenshots, fails on page errors.
// Usage: node visual/flow.cjs <outdir> [url]  (needs a Playwright install; set PW to its path). Not part of CI.
const {chromium}=require(process.env.PW || 'playwright');
const out=process.argv[2], url=process.argv[3]||'http://127.0.0.1:4174/?speed=4';
(async()=>{const b=await chromium.launch();const errs=[];
for(const [name,vp] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844}]]){
 const p=await b.newPage({viewport:vp});p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await p.goto(url,{waitUntil:'networkidle'});await p.waitForTimeout(600);
 await p.screenshot({path:`${out}/${name}-1-start.png`});
 let i=2;
 while(i<7){const n=p.locator('.next');try{await n.waitFor({timeout:20000})}catch{break}
  await p.waitForTimeout(700);const lbl=(await n.textContent()).replace(/\W+/g,'-').toLowerCase();
  await p.screenshot({path:`${out}/${name}-${i}-${lbl}.png`});i++;await n.click();await p.waitForTimeout(300);}
 await p.waitForFunction(()=>window.done,null,{timeout:30000}).catch(()=>{});await p.waitForTimeout(800);
 await p.screenshot({path:`${out}/${name}-${i}-end.png`});
 const taps=await p.evaluate(()=>window.taps);console.log(name,'taps',taps);await p.close();}
console.log('errors',JSON.stringify(errs));await b.close();if(errs.length)process.exit(1);})();
