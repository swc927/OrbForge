// Orb Forge by SWC v1.1
// Added richer animations and Web Audio sound effects

const SAVE_KEY = "orb_forge_save_v1";

const defaultState = () => ({
  version: 2,
  orbs: 0,
  totalOrbs: 0,
  level: 1,
  xp: 0,
  xpMax: 50,
  perClick: 1,
  passive: 0,
  bestLevel: 1,
  soundOn: true,
  upgrades: {
    clickPower: { level: 0 },
    drones: { level: 0 },
    crit: { level: 0 },
    overclock: { level: 0 }
  },
  achievements: {},
  lastSave: Date.now()
});

let state = loadState();

function loadState(){
  try{
    const raw = localStorage.getItem(SAVE_KEY);
    if(!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return { ...defaultState(), ...parsed };
  }catch(e){
    console.error("Failed to load save", e);
    return defaultState();
  }
}

function saveState(){
  try{
    state.lastSave = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  }catch(e){
    console.error("Failed to save", e);
  }
}

// Sound engine using Web Audio
class SoundEngine {
  constructor(){
    this.ctx = null;
  }
  ensure(){
    if(!this.ctx){
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
  }
  play(freq=440, dur=0.12, type="sine", gain=0.08){
    if(!state.soundOn) return;
    this.ensure();
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  click(){ this.play(420 + Math.random()*40, 0.08, "sine", 0.07); }
  crit(){
    if(!state.soundOn) return;
    this.ensure();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.18);
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(0.09, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  }
  buy(){ this.play(320, 0.09, "triangle", 0.07); }
  level(){
    this.play(523.25, 0.12, "sine", 0.09);
    setTimeout(()=>this.play(659.25, 0.12, "sine", 0.09), 90);
    setTimeout(()=>this.play(783.99, 0.16, "sine", 0.09), 180);
  }
  achievement(){
    this.play(600, 0.1, "triangle", 0.08);
    setTimeout(()=>this.play(760, 0.1, "triangle", 0.08), 90);
  }
}
const SND = new SoundEngine();

// Utility
const fmt = n => n >= 1e9 ? (n/1e9).toFixed(2) + "B"
            : n >= 1e6 ? (n/1e6).toFixed(2) + "M"
            : n >= 1e3 ? (n/1e3).toFixed(2) + "K"
            : Math.floor(n).toString();

// Level logic
function gainXp(amount){
  state.xp += amount;
  let ding = false;
  while(state.xp >= state.xpMax){
    state.xp -= state.xpMax;
    state.level += 1;
    state.bestLevel = Math.max(state.bestLevel, state.level);
    state.xpMax = Math.floor(state.xpMax * 1.22 + 10);
    state.orbs += state.level * 2;
    pushToast(`Level up to ${state.level}!`);
    xpPulse();
    confetti();
    ding = true;
  }
  if(ding) SND.level();
}

// Achievements
const ACHIEVEMENTS = [
  { id: "first-blood", name: "First forge", cond: s => s.totalOrbs >= 1, desc: "Mint your first orb" },
  { id: "hundred", name: "Hundred", cond: s => s.totalOrbs >= 100, desc: "Reach 100 total orbs" },
  { id: "thousand", name: "Thousand", cond: s => s.totalOrbs >= 1000, desc: "Reach 1000 total orbs" },
  { id: "lvl5", name: "Awakening", cond: s => s.bestLevel >= 5, desc: "Reach level 5" },
  { id: "lvl10", name: "Ascension", cond: s => s.bestLevel >= 10, desc: "Reach level 10" },
  { id: "shopper", name: "Shopper", cond: s => s.upgrades.clickPower.level + s.upgrades.drones.level + s.upgrades.crit.level + s.upgrades.overclock.level >= 5, desc: "Buy 5 upgrades" },
];

function checkAchievements(){
  let unlocked = false;
  for(const a of ACHIEVEMENTS){
    if(!state.achievements[a.id] && a.cond(state)){
      state.achievements[a.id] = { at: Date.now() };
      pushToast(`Achievement unlocked: ${a.name}`);
      SND.achievement();
      unlocked = true;
    }
  }
  if(unlocked) renderAchievements();
}

// Upgrades
const UPGRADE_DEFS = {
  clickPower: {
    name: "Click power",
    desc: lvl => `Increase per click by ${1 + lvl}`,
    effect: lvl => { state.perClick = 1 + lvl * 1 + state.upgrades.overclock.level; },
    cost: lvl => Math.floor(25 * Math.pow(1.7, lvl))
  },
  drones: {
    name: "Orbital drones",
    desc: lvl => `Passive income ${lvl} per second`,
    effect: lvl => { state.passive = lvl; },
    cost: lvl => Math.floor(50 * Math.pow(1.8, lvl))
  },
  crit: {
    name: "Critical core",
    desc: lvl => `Small chance for triple click`,
    effect: lvl => {}, // handled on click
    cost: lvl => Math.floor(120 * Math.pow(1.85, lvl))
  },
  overclock: {
    name: "Overclock",
    desc: lvl => `Flat bonus to per click`,
    effect: lvl => { state.perClick = 1 + state.upgrades.clickPower.level + lvl; },
    cost: lvl => Math.floor(80 * Math.pow(1.9, lvl))
  }
};

function recalcEffects(){
  for(const key of Object.keys(UPGRADE_DEFS)){
    const d = UPGRADE_DEFS[key];
    d.effect(state.upgrades[key].level);
  }
}

function tryBuyUpgrade(key){
  const def = UPGRADE_DEFS[key];
  const lvl = state.upgrades[key].level;
  const price = def.cost(lvl);
  if(state.orbs < price) return;
  state.orbs -= price;
  state.upgrades[key].level += 1;
  recalcEffects();
  renderShop();
  updateUI();
  checkAchievements();
  SND.buy();
}

function buildShop(){
  const el = document.getElementById("shop-list");
  el.innerHTML = "";
  for(const key of Object.keys(UPGRADE_DEFS)){
    const box = document.createElement("div");
    box.className = "card";
    box.innerHTML = `
      <h3>${UPGRADE_DEFS[key].name}</h3>
      <div class="desc" id="desc-${key}"></div>
      <div class="row">
        <div>
          <div>Level <strong id="lvl-${key}">0</strong></div>
          <div>Cost <strong id="cost-${key}">0</strong></div>
        </div>
        <button id="buy-${key}" class="btn">Buy</button>
      </div>
    `;
    el.appendChild(box);
    document.getElementById(`buy-${key}`).addEventListener("click", () => tryBuyUpgrade(key));
  }
}

function renderShop(){
  for(const key of Object.keys(UPGRADE_DEFS)){
    const lvl = state.upgrades[key].level;
    document.getElementById(`lvl-${key}`).textContent = lvl;
    document.getElementById(`cost-${key}`).textContent = fmt(UPGRADE_DEFS[key].cost(lvl));
    document.getElementById(`desc-${key}`).textContent = UPGRADE_DEFS[key].desc(lvl);
  }
}

// Achievements UI
function renderAchievements(){
  const list = document.getElementById("achievements-list");
  list.innerHTML = "";
  ACHIEVEMENTS.forEach(a => {
    const li = document.createElement("li");
    li.className = "achv";
    const unlocked = !!state.achievements[a.id];
    li.style.opacity = unlocked ? 1 : 0.5;
    li.innerHTML = `
      <div class="badge"></div>
      <div>
        <div class="name">${a.name}</div>
        <div class="meta">${a.desc}${unlocked ? "  ✓" : ""}</div>
      </div>
    `;
    list.appendChild(li);
  });
}

// UI update
function updateUI(){
  document.getElementById("stat-orbs").textContent = fmt(state.orbs);
  document.getElementById("stat-level").textContent = state.level;
  document.getElementById("stat-xp").textContent = state.xp;
  document.getElementById("stat-xpmax").textContent = state.xpMax;
  document.getElementById("per-click").textContent = fmt(state.perClick);
  document.getElementById("per-sec").textContent = fmt(state.passive);
  document.getElementById("stat-best").textContent = state.bestLevel;

  const pct = Math.max(0, Math.min(100, Math.floor((state.xp / state.xpMax) * 100)));
  document.getElementById("xp-bar").style.width = pct + "%";

  for(const key of Object.keys(UPGRADE_DEFS)){
    const price = UPGRADE_DEFS[key].cost(state.upgrades[key].level);
    const btn = document.getElementById(`buy-${key}`);
    if(btn) btn.disabled = state.orbs < price;
  }
}

// Toasts
function pushToast(text){
  const t = document.createElement("div");
  t.textContent = text;
  t.style.position = "fixed";
  t.style.left = "50%";
  t.style.bottom = "30px";
  t.style.transform = "translateX(-50%)";
  t.style.padding = "10px 14px";
  t.style.borderRadius = "10px";
  t.style.border = "1px solid rgba(122,162,255,0.4)";
  t.style.background = "rgba(17,26,51,0.9)";
  t.style.color = "#e9f1ff";
  t.style.boxShadow = "0 0 20px rgba(122,162,255,0.4)";
  t.style.zIndex = "999";
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1600);
}

// Click handling with extra delight
function handleForgeClick(ev){
  let amount = state.perClick;
  const chance = Math.min(0.35, 0.02 + state.upgrades.crit.level * 0.01);
  if(Math.random() < chance){
    amount *= 3;
    burst(ev);
    SND.crit();
  } else {
    ripple(ev);
    SND.click();
  }
  state.orbs += amount;
  state.totalOrbs += amount;
  gainXp(Math.max(1, Math.floor(amount * 0.4)));
  checkAchievements();
  updateUI();
  wobbleButton(ev);
  sparkleTrail(ev);
}

// Ripple on the button
function ripple(ev){
  const btn = document.getElementById("forge-btn");
  const rect = btn.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const el = document.createElement("span");
  el.className = "ripple";
  el.style.left = x + "px";
  el.style.top = y + "px";
  btn.appendChild(el);
  setTimeout(() => el.remove(), 800);
}

// Burst confetti around cursor
function burst(ev){
  const layer = document.getElementById("burst-layer");
  const N = 18;
  for(let i=0; i<N; i++){
    const dot = document.createElement("span");
    dot.style.position = "fixed";
    dot.style.width = "6px";
    dot.style.height = "6px";
    dot.style.borderRadius = "50%";
    dot.style.left = ev.clientX + "px";
    dot.style.top = ev.clientY + "px";
    dot.style.background = "radial-gradient(circle, #fff, rgba(122,162,255,0.6) 60%, transparent 70%)";
    dot.style.boxShadow = "0 0 12px rgba(122,162,255,0.6)";
    dot.style.pointerEvents = "none";
    dot.style.zIndex = 20;
    layer.appendChild(dot);
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 80;
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist;
    dot.animate([
      { transform: "translate(0,0)", opacity: 1 },
      { transform: `translate(${tx}px, ${ty}px)`, opacity: 0 }
    ], { duration: 800 + Math.random()*300, easing: "cubic-bezier(.2,.7,.1,1)" }).onfinish = () => dot.remove();
  }
}

// Extra confetti on level up
function confetti(){
  const centerX = window.innerWidth / 2;
  const centerY = 220;
  const layer = document.getElementById("burst-layer");
  for(let i=0; i<40; i++){
    const dot = document.createElement("span");
    dot.style.position = "fixed";
    dot.style.width = "6px";
    dot.style.height = "6px";
    dot.style.borderRadius = "50%";
    dot.style.left = centerX + "px";
    dot.style.top = centerY + "px";
    dot.style.background = "radial-gradient(circle, #fff, rgba(176,122,255,0.6) 60%, transparent 70%)";
    dot.style.boxShadow = "0 0 12px rgba(176,122,255,0.6)";
    dot.style.pointerEvents = "none";
    dot.style.zIndex = 20;
    layer.appendChild(dot);
    const angle = Math.random() * Math.PI * 2;
    const dist = 120 + Math.random() * 120;
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist;
    dot.animate([
      { transform: "translate(0,0)", opacity: 1 },
      { transform: `translate(${tx}px, ${ty}px)`, opacity: 0 }
    ], { duration: 1100 + Math.random()*400, easing: "cubic-bezier(.2,.7,.1,1)" }).onfinish = () => dot.remove();
  }
}

// XP bar pulse
function xpPulse(){
  const bar = document.querySelector(".bar.sparkle");
  bar.animate([
    { filter: "brightness(1)" },
    { filter: "brightness(1.4)" },
    { filter: "brightness(1)" }
  ], { duration: 600, easing: "ease" });
}

// Slight tilt on mouse
function wobbleButton(ev){
  const btn = document.getElementById("forge-btn");
  const rect = btn.getBoundingClientRect();
  const cx = rect.left + rect.width/2;
  const cy = rect.top + rect.height/2;
  const dx = (ev.clientX - cx)/rect.width;
  const dy = (ev.clientY - cy)/rect.height;
  btn.style.transform = `rotateX(${dy*-10}deg) rotateY(${dx*10}deg) scale(0.995)`;
  setTimeout(()=>{ btn.style.transform = ""; }, 140);
}

// Sparkle trail following the cursor
function sparkleTrail(ev){
  const layer = document.getElementById("burst-layer");
  for(let i=0;i<3;i++){
    const s = document.createElement("span");
    s.style.position = "fixed";
    s.style.width = "4px";
    s.style.height = "4px";
    s.style.borderRadius = "50%";
    s.style.left = (ev.clientX + (Math.random()-0.5)*12) + "px";
    s.style.top = (ev.clientY + (Math.random()-0.5)*12) + "px";
    s.style.background = "radial-gradient(circle, #fff, rgba(122,255,209,0.8) 60%, transparent 70%)";
    s.style.boxShadow = "0 0 10px rgba(122,255,209,0.6)";
    s.style.pointerEvents = "none";
    s.style.zIndex = 19;
    layer.appendChild(s);
    s.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-20px)", opacity: 0 }], { duration: 600, easing: "ease-out" }).onfinish = ()=> s.remove();
  }
}

// Passive income tick
setInterval(() => {
  if(state.passive > 0){
    state.orbs += state.passive;
    state.totalOrbs += state.passive;
    gainXp(Math.max(1, Math.floor(state.passive * 0.3)));
    checkAchievements();
    updateUI();
  }
}, 1000);

// Auto save
setInterval(() => { saveState(); }, 5000);

// Controls
function resetGame(){
  if(!confirm("Reset all progress  This cannot be undone")){
    return;
  }
  state = defaultState();
  recalcEffects();
  renderShop();
  renderAchievements();
  updateUI();
  saveState();
}

function openHelp(){
  const d = document.getElementById("help-dialog");
  d.showModal();
}
function closeHelp(){
  const d = document.getElementById("help-dialog");
  d.close();
}

// Background canvas animation
function startBackground(){
  const canvas = document.getElementById("bg-canvas");
  const ctx = canvas.getContext("2d");
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  function size(){
    canvas.width = innerWidth * DPR;
    canvas.height = innerHeight * DPR;
  }
  size();
  window.addEventListener("resize", size);
  const dots = Array.from({length: 80}, () => ({
    x: Math.random()*canvas.width,
    y: Math.random()*canvas.height,
    r: 1 + Math.random()*2,
    vx: -0.2 + Math.random()*0.4,
    vy: -0.2 + Math.random()*0.4
  }));
  function tick(){
    ctx.clearRect(0,0,canvas.width, canvas.height);
    for(const d of dots){
      d.x += d.vx;
      d.y += d.vy;
      if(d.x < 0 || d.x > canvas.width) d.vx *= -1;
      if(d.y < 0 || d.y > canvas.height) d.vy *= -1;
    }
    // draw connections
    for(let i=0;i<dots.length;i++){
      for(let j=i+1;j<dots.length;j++){
        const a = dots[i], b = dots[j];
        const dx = a.x-b.x, dy = a.y-b.y;
        const dist2 = dx*dx + dy*dy;
        if(dist2 < (140*DPR)*(140*DPR)){
          const alpha = 1 - Math.sqrt(dist2)/(140*DPR);
          ctx.strokeStyle = `rgba(150, 170, 255, ${alpha*0.1})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    // draw dots
    for(const d of dots){
      ctx.beginPath();
      ctx.fillStyle = "rgba(180, 200, 255, 0.7)";
      ctx.shadowColor = "rgba(122,162,255,0.6)";
      ctx.shadowBlur = 8;
      ctx.arc(d.x, d.y, d.r, 0, Math.PI*2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }
  tick();
}

// Boot
function boot(){
  buildShop();
  recalcEffects();
  renderShop();
  renderAchievements();
  updateUI();
  startBackground();

  document.getElementById("forge-btn").addEventListener("click", handleForgeClick);
  document.getElementById("btn-save").addEventListener("click", () => { saveState(); pushToast("Saved"); });
  document.getElementById("btn-reset").addEventListener("click", resetGame);
  document.getElementById("btn-help").addEventListener("click", openHelp);
  document.getElementById("help-close").addEventListener("click", closeHelp);

  // Space to forge
  document.addEventListener("keydown", e => {
    if(e.code === "Space" && !e.repeat && !e.target.closest?.("button, input, select, textarea, a, [contenteditable]")){
      const rect = document.getElementById("forge-btn").getBoundingClientRect();
      const ev = { clientX: rect.left + rect.width/2, clientY: rect.top + rect.height/2 };
      handleForgeClick(ev);
      e.preventDefault();
    }
  });

  // Sound toggle
  const btnSound = document.getElementById("btn-sound");
  btnSound.setAttribute("aria-pressed", state.soundOn ? "true" : "false");
  btnSound.textContent = state.soundOn ? "Sound On" : "Sound Off";
  btnSound.addEventListener("click", () => {
    state.soundOn = !state.soundOn;
    btnSound.setAttribute("aria-pressed", state.soundOn ? "true" : "false");
    btnSound.textContent = state.soundOn ? "Sound On" : "Sound Off";
    saveState();
    if(state.soundOn){ SND.play(500, 0.08, "sine", 0.06); }
  });
}
document.addEventListener("DOMContentLoaded", boot);
