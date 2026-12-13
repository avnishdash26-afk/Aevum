const fs=require('fs');const path=require('path');const math=require('mathjs');
const VARS_PATH=path.join(__dirname,'..','database','mathVariables.json');
function loadVars(){try{if(!fs.existsSync(VARS_PATH)){fs.writeFileSync(VARS_PATH,'{}');return{};}const r=fs.readFileSync(VARS_PATH,'utf8');return r.trim()?JSON.parse(r):{};}catch(e){return{};}}
function saveVars(d){try{fs.writeFileSync(VARS_PATH,JSON.stringify(d,null,2));}catch(e){}}
function getVars(cid){const d=loadVars();return d[cid]||{};}
function setVar(cid,n,v){const d=loadVars();if(!d[cid])d[cid]={};d[cid][n]=v;saveVars(d);}

const SUP={'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁺':'+','⁻':'-'};
const FRAC={'¼':'(1/4)','½':'(1/2)','¾':'(3/4)','⅐':'(1/7)','⅑':'(1/9)','⅒':'(1/10)','⅓':'(1/3)','⅔':'(2/3)','⅕':'(1/5)','⅖':'(2/5)','⅗':'(3/5)','⅘':'(4/5)','⅙':'(1/6)','⅚':'(5/6)','⅛':'(1/8)','⅜':'(3/8)','⅝':'(5/8)','⅞':'(7/8)'};

function normalize(input){
  let e=input;
  for(const[s,r]of Object.entries(FRAC))e=e.split(s).join(r);
  e=e.replace(/(\^?)([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g,(m,c,run)=>'^'+run.split('').map(ch=>SUP[ch]).join(''));
  e=e.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-').replace(/–/g,'-').replace(/—/g,'-').replace(/·/g,'*')
    .replace(/π/g,`(${Math.PI})`).replace(/\bpi\b/gi,`(${Math.PI})`)
    .replace(/\bsquare root of\b/gi,'√').replace(/\bcube root of\b/gi,'∛')
    .replace(/\bdivided by\b/gi,'/').replace(/\bof\b/gi,'*').replace(/\btimes\b/gi,'*')
    .replace(/\bupon\b/gi,'/').replace(/\bover\b/gi,'/').replace(/\bper\b/gi,'/')
    .replace(/\bplus\b/gi,'+').replace(/\bminus\b/gi,'-');
  return e;
}

const FN=['sqrt','sin','cos','tan','cot','sec','csc','asin','acos','atan','acot','asec','acsc','log','ln','abs','square','cube','root','cbrt','nthroot','add','subtract','multiply','divide','power','pow','mod','factorial','exp','sum','percent'];
const SYM='+-*/^()[]{}√∛∜%!°|±∓∞=≠<>≤≥≈,';
const LET=/[a-zA-Zα-ωΑ-Ω]/;

function tokenize(e){
  const t=[];let i=0;
  while(i<e.length){
    const c=e[i];
    if(/\s/.test(c)){i++;continue;}
    if(/[0-9.]/.test(c)){let n='';while(i<e.length&&/[0-9.]/.test(e[i])){n+=e[i];i++;}t.push({type:'NUM',v:parseFloat(n)});continue;}
    if(LET.test(c)){let w='';while(i<e.length&&LET.test(e[i])){w+=e[i];i++;}const lo=w.toLowerCase();
      if(FN.includes(lo))t.push({type:'FN',v:lo});else t.push({type:'ID',v:w});continue;}
    if(c==='<'&&e[i+1]==='='){t.push({type:'≤'});i+=2;continue;}
    if(c==='>'&&e[i+1]==='='){t.push({type:'≥'});i+=2;continue;}
    if(c==='!'&&e[i+1]==='='){t.push({type:'≠'});i+=2;continue;}
    if(c==='='&&e[i+1]==='='){t.push({type:'='});i+=2;continue;}
    if(SYM.includes(c)){t.push({type:c});i++;continue;}
    throw new Error(`Unexpected character: "${c}"`);
  }
  t.push({type:'EOF'});return t;
}

class P{
  constructor(t,vars){this.t=t;this.p=0;this.vars=vars||{};}
  pk(){return this.t[this.p];}
  cs(ty){const tok=this.pk();if(ty&&tok.type!==ty)throw new Error(`Expected "${ty}" but got "${tok.type}"`);this.p++;return tok;}
  expr(){let v=this.term();while(this.pk().type==='+'||this.pk().type==='-'){const o=this.cs().type;const r=this.term();v=o==='+'?v+r:v-r;}return v;}
  term(){let v=this.un();while(this.pk().type==='*'||this.pk().type==='/'){const o=this.cs().type;const r=this.un();if(o==='/'&&r===0)throw new Error('Division by zero');v=o==='*'?v*r:v/r;}return v;}
  un(){if(this.pk().type==='-'){this.cs();return -this.pow();}if(this.pk().type==='+'){this.cs();return this.pow();}return this.pow();}
  pow(){const b=this.post();if(this.pk().type==='^'){this.cs();const ex=this.un();return Math.pow(b,ex);}return b;}
  post(){let v=this.atom();while(['%','!','°'].includes(this.pk().type)){const o=this.cs().type;if(o==='%')v=v/100;else if(o==='°'){/* no-op: trig already assumes degrees */}else v=this.fact(v);}return v;}
  fact(n){if(n<0||!Number.isInteger(n))throw new Error('Factorial requires a non-negative integer');if(n>170)throw new Error('Factorial too large');let r=1;for(let i=2;i<=n;i++)r*=i;return r;}
  atom(){
    const tok=this.pk();
    if(tok.type==='NUM'){this.cs();return tok.v;}
    if(tok.type==='ID'){this.cs();if(tok.v==='e')return Math.E;if(!(tok.v in this.vars))throw new Error(`Undefined variable: ${tok.v}. Define it first, e.g. ${tok.v} = 30`);return this.vars[tok.v];}
    if(tok.type==='∞'){this.cs();return Infinity;}
    if(tok.type==='('){this.cs();const v=this.expr();this.cs(')');return v;}
    if(tok.type==='['){this.cs();const v=this.expr();this.cs(']');return v;}
    if(tok.type==='{'){this.cs();const v=this.expr();this.cs('}');return v;}
    if(tok.type==='|'){this.cs();const v=this.expr();this.cs('|');return Math.abs(v);}
    if(tok.type==='√'){this.cs();return this.sq(this.atom());}
    if(tok.type==='∛'){this.cs();return Math.cbrt(this.atom());}
    if(tok.type==='∜'){this.cs();return Math.pow(this.atom(),0.25);}
    if(tok.type==='FN'){this.cs();const args=[];if(this.pk().type==='('){this.cs('(');if(this.pk().type!==')'){args.push(this.expr());while(this.pk().type===','){this.cs();args.push(this.expr());}}this.cs(')');}else{args.push(this.un());}return this.applyFnAny(tok.v,args);}
    throw new Error(`Unexpected token: "${tok.type}"`);
  }
  sq(x){if(x<0)throw new Error('Cannot take square root of a negative number');return Math.sqrt(x);}
  applyFnAny(n,args){
    const EXT=['square','cube','root','cbrt','nthroot','add','subtract','multiply','divide','power','pow','mod','factorial','exp','sum','percent'];
    if(!EXT.includes(n)){
      if(args.length!==1)throw new Error(`${n} takes exactly 1 value`);
      return this.applyFn(n,args[0]);
    }
    const need=k=>{if(args.length!==k)throw new Error(`${n} takes exactly ${k} value${k===1?'':'s'}`);};
    switch(n){
      case'square':need(1);return args[0]*args[0];
      case'cube':need(1);return Math.pow(args[0],3);
      case'root':if(args.length===1)return this.sq(args[0]);if(args.length===2)return this.nthRoot(args[0],args[1]);throw new Error('root takes 1 value, or 2 values for an nth root');
      case'cbrt':need(1);return Math.cbrt(args[0]);
      case'nthroot':need(2);return this.nthRoot(args[0],args[1]);
      case'add':case'sum':if(args.length<1)throw new Error(`${n} needs at least 1 value`);return args.reduce((s,v)=>s+v,0);
      case'subtract':need(2);return args[0]-args[1];
      case'multiply':if(args.length<1)throw new Error('multiply needs at least 1 value');return args.reduce((p,v)=>p*v,1);
      case'divide':need(2);if(args[1]===0)throw new Error('Division by zero');return args[0]/args[1];
      case'power':case'pow':need(2);return Math.pow(args[0],args[1]);
      case'mod':need(2);if(args[1]===0)throw new Error('Modulo by zero');return args[0]%args[1];
      case'factorial':need(1);return this.fact(args[0]);
      case'exp':need(1);return Math.exp(args[0]);
      case'percent':need(2);return args[0]/100*args[1];
    }
    throw new Error(`Unknown function: ${n}`);
  }
  nthRoot(x,n){
    if(!Number.isInteger(n)||n<1)throw new Error('Root degree must be a positive whole number');
    if(x<0){if(n%2===1)return -Math.pow(-x,1/n);throw new Error('Cannot take an even root of a negative number');}
    return Math.pow(x,1/n);
  }
  applyFn(n,a){
    const r=a*(Math.PI/180);
    switch(n){
      case'sqrt':return this.sq(a);
      case'sin':return Math.sin(r);case'cos':return Math.cos(r);case'tan':return Math.tan(r);
      case'cot':return 1/Math.tan(r);case'sec':return 1/Math.cos(r);case'csc':return 1/Math.sin(r);
      case'asin':return Math.asin(a)*(180/Math.PI);case'acos':return Math.acos(a)*(180/Math.PI);case'atan':return Math.atan(a)*(180/Math.PI);
      case'acot':return Math.atan(1/a)*(180/Math.PI);case'asec':return Math.acos(1/a)*(180/Math.PI);case'acsc':return Math.asin(1/a)*(180/Math.PI);
      case'log':if(a<=0)throw new Error('Cannot take log of a non-positive number');return Math.log10(a);
      case'ln':if(a<=0)throw new Error('Cannot take ln of a non-positive number');return Math.log(a);
      case'abs':return Math.abs(a);
      default:throw new Error(`Unknown function: ${n}`);
    }
  }
}

function evalSingle(e,vars){const tk=tokenize(e);const p=new P(tk,vars);const r=p.expr();if(p.pk().type!=='EOF')throw new Error(`Unexpected token after expression: "${p.pk().type}"`);if(Number.isNaN(r))throw new Error('Result is not a number');return r;}

function topComparison(e){
  const ops=['≤','≥','≠','≈','=','<','>'];let d=0;
  for(let i=0;i<e.length;i++){const c=e[i];if(c==='('||c==='|')d++;else if(c===')')d=Math.max(0,d-1);else if(d===0&&ops.includes(c))return{i,op:c};}
  return null;
}

function evalTop(raw,vars){
  const n=normalize(raw);
  const cmp=topComparison(n);
  if(cmp){
    const l=n.slice(0,cmp.i),rr=n.slice(cmp.i+1);
    const lv=evalSingle(l,vars),rv=evalSingle(rr,vars);
    let res;
    switch(cmp.op){case'=':res=lv===rv;break;case'≠':res=lv!==rv;break;case'<':res=lv<rv;break;case'>':res=lv>rv;break;case'≤':res=lv<=rv;break;case'≥':res=lv>=rv;break;case'≈':res=Math.abs(lv-rv)<1e-9;break;}
    return{type:'boolean',value:res};
  }
  if(n.includes('±')||n.includes('∓')){
    const a=n.replace(/±/g,'+').replace(/∓/g,'-'),b=n.replace(/±/g,'-').replace(/∓/g,'+');
    return{type:'dual',values:[evalSingle(a,vars),evalSingle(b,vars)]};
  }
  return{type:'number',value:evalSingle(n,vars)};
}

function evalNumeric(e,vars){const r=evalTop(e,vars);if(r.type!=='number')throw new Error('Right-hand side of an assignment must be a plain number');return r.value;}

function handleDerivative(input){
  let m=input.match(/^(?:d\/dx|derivative)\s*\(\s*(.+?)\s*(?:,\s*([a-zA-Zα-ωΑ-Ω])\s*)?\)$/i);
  let v='x',expr;
  if(m){expr=m[1];v=m[2]||'x';}
  else{m=input.match(/^∂\s*\/\s*∂([a-zA-Zα-ωΑ-Ω])\s*\(\s*(.+?)\s*\)$/);if(!m)throw new Error('Could not parse derivative. Try: d/dx(x^2) or derivative(x^2, x)');v=m[1];expr=m[2];}
  try{return math.derivative(expr,v).toString();}catch(e){throw new Error(`Could not compute derivative: ${e.message}`);}
}

function integrateTerm(term,v){
  if(term===`sin(${v})`)return`-cos(${v})`;
  if(term===`cos(${v})`)return`sin(${v})`;
  if(term===`e^${v}`||term===`exp(${v})`)return`e^${v}`;
  if(term===`1/${v}`)return`ln(${v})`;
  let m=term.match(new RegExp(`^(-?\\d*\\.?\\d*)\\*?${v}\\^(-?\\d+\\.?\\d*)$`));
  if(m){const c=m[1]===''?1:m[1]==='-'?-1:parseFloat(m[1]);const n=parseFloat(m[2]);if(n===-1)return`${c===1?'':c+'*'}ln(${v})`;const nc=c/(n+1);return`${nc}*${v}^${n+1}`;}
  m=term.match(new RegExp(`^(-?\\d*\\.?\\d*)\\*?${v}$`));
  if(m){const c=m[1]===''?1:m[1]==='-'?-1:parseFloat(m[1]);return`${c/2}*${v}^2`;}
  if(/^-?\d+\.?\d*$/.test(term))return`${term}*${v}`;
  return null;
}

function handleIntegral(input){
  let m=input.match(/^(?:∫|integral)\s*(.+?)\s*d([a-zA-Zα-ωΑ-Ω])$/);
  if(!m)m=input.match(/^integral\s*\(\s*(.+?)\s*,\s*([a-zA-Zα-ωΑ-Ω])\s*\)$/i);
  if(!m)throw new Error('Could not parse integral. Try: ∫ x^2 dx or integral(x^2, x)');
  const expr=m[1].trim(),v=m[2];
  const terms=expr.replace(/-/g,'+-').split('+').map(t=>t.trim()).filter(Boolean);
  const results=[];
  for(const term of terms){const r=integrateTerm(term,v);if(r===null)throw new Error('This integral is too complex for the built-in antiderivative table (only supports polynomial terms like x^n and basic sin/cos/eˣ/1/x). General symbolic integration is not something mathjs or any calculator can fully solve.');results.push(r);}
  return results.join(' + ').replace(/\+ -/g,'- ')+' + C';
}

function handleLimit(input){
  let m=input.match(/^(?:lim|limit)\s*([a-zA-Zα-ωΑ-Ω])\s*(?:→|->)\s*([^\s(]+)\s*\(?\s*(.+?)\s*\)?$/i);
  if(!m)m=input.match(/^(?:lim|limit)\s*\(\s*([a-zA-Zα-ωΑ-Ω])\s*(?:→|->)\s*([^,]+)\s*,\s*(.+)\s*\)$/i);
  if(!m)throw new Error('Could not parse limit. Try: lim x→0 sin(x)/x');
  const v=m[1],ts=m[2].trim(),expr=m[3].trim();
  const target=ts==='∞'||/^infinity$/i.test(ts)?Infinity:ts==='-∞'?-Infinity:parseFloat(ts);
  const at=x=>math.evaluate(expr,{[v]:x});
  let p1,p2;
  if(target===Infinity){p1=1e8;p2=1e9;}else if(target===-Infinity){p1=-1e8;p2=-1e9;}else{p1=target+0.00001;p2=target+0.000001;}
  let v1,v2;
  try{v1=at(p1);v2=at(p2);}catch(e){throw new Error(`Could not evaluate near the limit point: ${e.message}`);}
  if(isFinite(v1)&&isFinite(v2)&&Math.abs(v1-v2)>0.001)throw new Error("This limit does not appear to converge numerically (or needs symbolic techniques like L'Hopital's rule).");
  return v2;
}

function handleSummation(input){
  let m=input.match(/^[Σ∑]\s*\(\s*([a-zA-Zα-ωΑ-Ω])\s*=\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*(.+)$/);
  let v,s,en,expr;
  if(m){[,v,s,en,expr]=m;}
  else{m=input.match(/^(?:sum|summation)\s*\(\s*([a-zA-Zα-ωΑ-Ω])\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(.+)\)$/i);
    if(m){[,v,s,en,expr]=m;}else{m=input.match(/^(?:sum|summation)\s*\(\s*([a-zA-Zα-ωΑ-Ω])\s*=\s*(-?\d+)\s*\.\.\s*(-?\d+)\s*,\s*(.+)\)$/i);if(m)[,v,s,en,expr]=m;}}
  if(!m)throw new Error('Could not parse summation. Try: Σ(i=1,5) i or sum(i,1,10,i)');
  s=parseInt(s,10);en=parseInt(en,10);
  if(en<s)throw new Error('Summation end must be >= start');
  if(en-s>100000)throw new Error('Summation range too large (max 100,000 terms)');
  let total=0;for(let i=s;i<=en;i++)total+=math.evaluate(expr,{[v]:i});
  return total;
}

function parseSetLit(str){const m=str.trim().match(/^\{\s*(.*?)\s*\}$/);if(!m)throw new Error(`Invalid set literal: ${str}`);if(m[1]==='')return new Set();return new Set(m[1].split(',').map(s=>parseFloat(s.trim())));}
function setStr(s){if(s.size===0)return'∅';return'{'+[...s].sort((a,b)=>a-b).join(',')+'}';}

function handleSet(input){
  const t=input.trim();
  if(t==='∅')return{type:'set',value:new Set()};
  let m=t.match(/^(.+?)\s*(∈|∉)\s*(\{.*\})$/);
  if(m){const el=parseFloat(m[1].trim());const s=parseSetLit(m[3]);const r=s.has(el);return{type:'boolean',value:m[2]==='∈'?r:!r};}
  m=t.match(/^(\{.*?\})\s*(⊂|⊆|⊃|⊇)\s*(\{.*?\})$/);
  if(m){const a=parseSetLit(m[1]),b=parseSetLit(m[3]),op=m[2];let r;
    if(op==='⊂')r=[...a].every(x=>b.has(x))&&a.size<b.size;
    else if(op==='⊆')r=[...a].every(x=>b.has(x));
    else if(op==='⊃')r=[...b].every(x=>a.has(x))&&b.size<a.size;
    else r=[...b].every(x=>a.has(x));
    return{type:'boolean',value:r};}
  m=t.match(/^(\{.*?\})\s*(∪|∩)\s*(\{.*?\})$/);
  if(m){const a=parseSetLit(m[1]),b=parseSetLit(m[3]);const rs=m[2]==='∪'?new Set([...a,...b]):new Set([...a].filter(x=>b.has(x)));return{type:'set',value:rs};}
  if(/^\{.*\}$/.test(t))return{type:'set',value:parseSetLit(t)};
  throw new Error('Could not parse set expression.');
}

function tokLogic(e){const t=[];let i=0;while(i<e.length){const c=e[i];if(/\s/.test(c)){i++;continue;}if(/[01]/.test(c)){let n='';while(i<e.length&&/[01.]/.test(e[i])){n+=e[i];i++;}t.push({type:'V',v:parseFloat(n)!==0});continue;}if('∧∨¬⇒⇔()'.includes(c)){t.push({type:c});i++;continue;}throw new Error(`Unexpected character in logic expression: "${c}"`);}t.push({type:'EOF'});return t;}

class LP{
  constructor(t){this.t=t;this.p=0;}
  pk(){return this.t[this.p];}
  cs(ty){const tok=this.pk();if(ty&&tok.type!==ty)throw new Error(`Expected "${ty}" in logic expression`);this.p++;return tok;}
  iff(){let l=this.imp();while(this.pk().type==='⇔'){this.cs();l=l===this.imp();}return l;}
  imp(){let l=this.or();while(this.pk().type==='⇒'){this.cs();l=!l||this.or();}return l;}
  or(){let l=this.and();while(this.pk().type==='∨'){this.cs();l=l||this.and();}return l;}
  and(){let l=this.not();while(this.pk().type==='∧'){this.cs();l=l&&this.not();}return l;}
  not(){if(this.pk().type==='¬'){this.cs();return!this.not();}return this.ab();}
  ab(){if(this.pk().type==='('){this.cs();const v=this.iff();this.cs(')');return v;}return this.cs('V').v;}
}

function handleLogic(input){
  let e=input.replace(/\bAND\b/gi,'∧').replace(/\bOR\b/gi,'∨').replace(/\bNOT\b/gi,'¬').replace(/\bIMPLIES\b/gi,'⇒').replace(/\bIFF\b/gi,'⇔').replace(/\btrue\b/gi,'1').replace(/\bfalse\b/gi,'0');
  e=e.replace(/(-?[\d.]+)\s*(≤|≥|≠|=|<|>|≈)\s*(-?[\d.]+)/g,(f,l,op,r)=>{const lv=parseFloat(l),rv=parseFloat(r);let res;switch(op){case'=':res=lv===rv;break;case'≠':res=lv!==rv;break;case'<':res=lv<rv;break;case'>':res=lv>rv;break;case'≤':res=lv<=rv;break;case'≥':res=lv>=rv;break;case'≈':res=Math.abs(lv-rv)<1e-9;break;}return res?'1':'0';});
  return Boolean(new LP(tokLogic(e)).iff());
}

function handleStats(input){
  const m=input.match(/^(mean|median|mode|variance|stdev|stddev|count|min|max|range)\s*\(\s*(.+)\s*\)$/i);
  if(!m)throw new Error('Could not parse statistics function.');
  const fn=m[1].toLowerCase();
  const args=m[2].trim().replace(/^\[|\]$/g,'');
  const nums=args.split(',').map(s=>parseFloat(s.trim())).filter(n=>!isNaN(n));
  if(nums.length===0)throw new Error('No valid numbers provided.');
  switch(fn){
    case'mean':return math.mean(nums);case'median':return math.median(nums);
    case'mode':{const mo=math.mode(nums);return Array.isArray(mo)?mo[0]:mo;}
    case'variance':return math.variance(nums);
    case'stdev':case'stddev':return math.std(nums);
    case'count':return nums.length;case'min':return Math.min(...nums);case'max':return Math.max(...nums);
    case'range':return Math.max(...nums)-Math.min(...nums);
  }
}

function getEventProb(vars,name){const k=`P(${name})`;if(!(k in vars))throw new Error(`${k} is not defined. Define it first, e.g. ${k}=0.5`);return vars[k];}

function handleProbability(input,vars){
  let m=input.match(/^P\(\s*([A-Za-z0-9]+)\s*\)$/);
  if(m)return{value:getEventProb(vars,m[1])};
  m=input.match(/^P\(\s*([A-Za-z0-9]+)\s*∩\s*([A-Za-z0-9]+)\s*\)$/);
  if(m){const jk=`P(${m[1]}∩${m[2]})`;if(jk in vars)return{value:vars[jk]};const pa=getEventProb(vars,m[1]),pb=getEventProb(vars,m[2]);return{value:pa*pb,note:'Assumes A and B are independent'};}
  m=input.match(/^P\(\s*([A-Za-z0-9]+)\s*∪\s*([A-Za-z0-9]+)\s*\)$/);
  if(m){const pa=getEventProb(vars,m[1]),pb=getEventProb(vars,m[2]);const jk=`P(${m[1]}∩${m[2]})`;const pj=jk in vars?vars[jk]:pa*pb;return{value:pa+pb-pj,note:jk in vars?undefined:'Assumes A and B are independent'};}
  m=input.match(/^P\(\s*([A-Za-z0-9]+)\s*\|\s*([A-Za-z0-9]+)\s*\)$/);
  if(m){const jk=`P(${m[1]}∩${m[2]})`;if(!(jk in vars))throw new Error(`Cannot compute P(${m[1]}|${m[2]}) — need ${jk} defined first.`);const pb=getEventProb(vars,m[2]);return{value:vars[jk]/pb};}
  throw new Error('Could not parse probability expression.');
}

function isSummation(input){return /=|\.\./.test(input)||/^sum\s*\(\s*[a-zA-Zα-ωΑ-Ω]\w*\s*,\s*-?\d+\s*,\s*-?\d+\s*,/i.test(input);}
function evaluate(rawInput,channelId){
  const input=rawInput.trim();
  if(!input)throw new Error('Empty expression. Give me something to calculate!');
  const key=channelId||'global';
  const vars=getVars(key);

  let m=input.match(/^P\(\s*([A-Za-z0-9]+)\s*\)\s*=\s*(.+)$/);
  if(m){const v=evalNumeric(m[2],vars);setVar(key,`P(${m[1]})`,v);return{type:'assignment',name:`P(${m[1]})`,value:v};}

  m=input.match(/^([a-zA-Zα-ωΑ-Ω][a-zA-Z0-9α-ωΑ-Ω]*)\s*=\s*(.+)$/);
  if(m&&!FN.includes(m[1].toLowerCase())&&m[1]!=='e'){const v=evalNumeric(m[2],vars);setVar(key,m[1],v);return{type:'assignment',name:m[1],value:v};}

  if(/^(d\/dx|derivative)\b/i.test(input)||input.startsWith('∂'))return{type:'symbolic',value:handleDerivative(input)};
  if(/^(∫|integral)\b/.test(input)||input.startsWith('∫'))return{type:'symbolic',value:handleIntegral(input)};
  if(/^(lim|limit)\b/i.test(input))return{type:'number',value:handleLimit(input),approximate:true};

  if(/^[Σ∑]/.test(input)||/^summation\b/i.test(input)||(/^sum\s*\(/i.test(input)&&isSummation(input)))return{type:'number',value:handleSummation(input)};

  if(/^P\(/.test(input)){const r=handleProbability(input,vars);return{type:'number',value:r.value,note:r.note};}

  const hasSetOp=/[∈∉⊂⊆⊃⊇∪∩]/.test(input);
  const isBareNumberSet=/^\{\s*-?\d+(\.\d+)?(\s*,\s*-?\d+(\.\d+)?)*\s*\}$/.test(input.trim());
  if(hasSetOp||input==='∅'||isBareNumberSet){
    const r=handleSet(input);
    return r.type==='set'?{type:'set',value:setStr(r.value)}:{type:'boolean',value:r.value};
  }

  if(/[∧∨¬⇒⇔]/.test(input)||/\b(AND|OR|NOT|IMPLIES|IFF)\b/i.test(input))return{type:'boolean',value:handleLogic(input)};

  if(/^(mean|median|mode|variance|stdev|stddev|count|min|max|range)\s*\(/i.test(input))return{type:'number',value:handleStats(input)};

  return evalTop(input,vars);
}

module.exports={evaluate,normalizeInput:normalize};
