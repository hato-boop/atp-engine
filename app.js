/* ATP ENGINE app */
(function(){
"use strict";
var D = window.ATP_DATA;
var LS_KEY = "atp-engine-v1";

var state = {
  tab:"circuit",
  phase:"glycolysis",
  resolution:"standard",
  fuel:"glucose",
  preset:"rest",
  cofactors:{Mg:true,B1:true,B2:true,B3:true,B5:true,Fe:true,CoQ10:true,aLA:true},
  quiz:{index:0, answers:[], finished:false, best:null, plays:0}
};
try{
  var saved = JSON.parse(localStorage.getItem(LS_KEY) || "null");
  if(saved){
    if(saved.resolution) state.resolution = saved.resolution;
    if(saved.fuel) state.fuel = saved.fuel;
    if(saved.preset) state.preset = saved.preset;
    if(saved.phase) state.phase = saved.phase;
    if(saved.cofactors) for(var k in state.cofactors) if(k in saved.cofactors) state.cofactors[k] = !!saved.cofactors[k];
    if(saved.quiz) state.quiz = Object.assign(state.quiz, saved.quiz);
  }
}catch(e){}
function save(){
  try{ localStorage.setItem(LS_KEY, JSON.stringify({
    resolution:state.resolution, fuel:state.fuel, preset:state.preset,
    phase:state.phase, cofactors:state.cofactors, quiz:state.quiz
  })); }catch(e){}
}

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
function cofactorById(id){ return D.cofactors.filter(function(c){return c.id===id;})[0]; }
function stepById(id){ return D.steps.filter(function(s){return s.id===id;})[0]; }
function phaseById(id){ return D.phases.filter(function(p){return p.id===id;})[0]; }
function stepsOf(phase){ return D.steps.filter(function(s){return s.phase===phase;}); }
function isOff(id){ return id in state.cofactors && !state.cofactors[id]; }
function stepBottleneck(step){ return step.cofactors.some(isOff); }

/* ---------- Simulation ---------- */
function stepCapacity(step){
  var off = step.cofactors.filter(isOff);
  if(!off.length) return 1;
  return Math.pow(0.22, off.length);
}
function phaseCapacity(phase){
  return Math.min.apply(null, stepsOf(phase).map(stepCapacity));
}
function simulate(){
  var glyCap = phaseCapacity("glycolysis");
  var pdhCap = phaseCapacity("pdh");
  var tcaCap = phaseCapacity("tca");
  /* ETC: complex II is partial, others critical */
  var etcSteps = stepsOf("etc");
  var etcCap = 1;
  etcSteps.forEach(function(s){
    var c = stepCapacity(s);
    if(s.id==="e2") c = 1 - (1-c)*0.35;
    etcCap = Math.min(etcCap, c);
  });
  var glyFlux = glyCap;
  var pdhFlux = Math.min(glyFlux, pdhCap);
  var tcaFluxRaw = Math.min(pdhFlux, tcaCap);
  var feedback = 0.3 + 0.7*etcCap; /* ETC stall backs up TCA/PDH */
  var tcaFlux = tcaFluxRaw * feedback;
  var pdhEff = pdhFlux * (0.45 + 0.55*etcCap);
  var atp = 2*glyFlux
          + 5*Math.min(glyFlux, etcCap)      /* cytosolic NADH */
          + 5*Math.min(pdhEff, etcCap)       /* PDH NADH */
          + 2*tcaFlux                        /* GTP */
          + 15*Math.min(tcaFlux, etcCap)     /* TCA NADH */
          + 3*Math.min(tcaFlux, etcCap);     /* FADH2 */
  atp = Math.max(0, Math.min(32, atp));
  var lactate = 5 + Math.max(0, glyFlux - pdhFlux)*85 + (1-etcCap)*32*glyFlux;
  if(glyFlux < 0.4) lactate = Math.min(lactate, 30);
  lactate = Math.max(0, Math.min(100, lactate));
  var ros = 8 + (1-etcCap)*62;
  if(isOff("CoQ10")) ros += 14;
  if(isOff("Fe")) ros += 10;
  if(isOff("B2")) ros += 6;
  ros = Math.max(0, Math.min(100, ros));
  return {atp:atp, eff:atp/32*100, lactate:lactate, ros:ros,
          glyFlux:glyFlux, pdhFlux:pdhFlux, tcaFlux:tcaFlux, etcCap:etcCap};
}
function riskLabel(v){ return v<30 ? "LOW" : v<60 ? "MID" : "HIGH"; }

function renderMeter(){
  var sim = simulate();
  $("meterAtp").textContent = String(Math.round(sim.atp));
  var eff = $("meterEff");
  eff.textContent = Math.round(sim.eff) + "%";
  eff.classList.toggle("warn", sim.eff < 70);
  var lit = Math.round(sim.eff/100*20);
  var html = "";
  for(var i=0;i<20;i++){
    var cls = i<lit ? (sim.eff<70 ? "on hot" : "on") : "";
    html += '<i class="'+cls+'"></i>';
  }
  $("segmentBar").innerHTML = html;
  [["lactateFill","lactateValue",sim.lactate],["rosFill","rosValue",sim.ros]].forEach(function(r){
    var fill = $(r[0]), val = $(r[1]);
    fill.style.width = Math.round(r[2]) + "%";
    fill.classList.toggle("warn", r[2] >= 60);
    val.textContent = riskLabel(r[2]);
    val.classList.toggle("warn", r[2] >= 60);
  });
  return sim;
}

/* ---------- Circuit diagram ---------- */
function nodeLabel(step){
  if(state.resolution==="simple"){
    if(step.label) return {main:step.label, sub:""};
    return {main:step.product, sub:""};
  }
  if(step.label) return {main:step.label, sub:step.substrate+" → "+step.product};
  return {main:step.substrate+" → "+step.product, sub:""};
}
function wrapText(text, max){
  /* split long Japanese/arrow labels into up to 2 lines */
  if(text.length <= max) return [text];
  var arrow = text.indexOf("→");
  if(arrow > 0) return [text.slice(0,arrow+1), text.slice(arrow+1).trim()];
  var mid = Math.ceil(text.length/2);
  return [text.slice(0,mid), text.slice(mid)];
}
function nodeText(step, x, y, anchor){
  var lab = nodeLabel(step);
  var lines = wrapText(lab.main, 13);
  var out = "";
  var startY = y - (lines.length-1)*8 + (state.resolution==="detail" ? -8 : 0);
  lines.forEach(function(line,i){
    out += '<text class="n-main" x="'+x+'" y="'+(startY+i*16)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(line)+'</text>';
  });
  var subY = startY + lines.length*16;
  if(state.resolution==="detail"){
    out += '<text class="n-sub" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.enzyme.length>18?step.enzyme.slice(0,18)+"…":step.enzyme)+'</text>';
    out += '<text class="n-energy" x="'+x+'" y="'+(subY+15)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  } else if(state.resolution==="standard" && step.cofactors.length){
    var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(syms)+'</text>';
  } else if(state.resolution==="simple"){
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  }
  return out;
}
function arrowV(x, y1, y2, bottleneck){
  var cls = bottleneck ? " bottleneck" : "";
  return '<line class="arrow'+cls+'" x1="'+x+'" y1="'+y1+'" x2="'+x+'" y2="'+(y2-7)+'"/>' +
         '<path class="arrow-head'+cls+'" d="M'+(x-5)+' '+(y2-8)+' L'+(x+5)+' '+(y2-8)+' L'+x+' '+y2+' Z"/>';
}
function linearDiagram(steps, opts){
  opts = opts || {};
  var W = 360, nodeW = 300, nodeH = state.resolution==="detail" ? 66 : 56, gap = 26;
  var H = steps.length*(nodeH+gap) - gap + 16;
  var x = (W-nodeW)/2;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="回路図">';
  if(opts.membrane){
    out += '<rect class="membrane" x="8" y="4" width="'+(W-16)+'" height="'+(H-8)+'" rx="8"/>';
    out += '<text class="center-label" x="'+(W-16)+'" y="20" text-anchor="end">INNER MEMBRANE</text>';
  }
  steps.forEach(function(step,i){
    var y = 8 + i*(nodeH+gap);
    if(i>0) out += arrowV(W/2, y-gap+2, y, stepBottleneck(step) || stepBottleneck(steps[i-1]));
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<rect x="'+x+'" y="'+y+'" width="'+nodeW+'" height="'+nodeH+'" rx="6"/>';
    out += '<text class="n-num" x="'+(x+10)+'" y="'+(y+15)+'">'+esc((step.label? "ETC " : "STEP ") + step.num)+'</text>';
    if(bn) out += '<text class="n-num" x="'+(x+nodeW-10)+'" y="'+(y+15)+'" text-anchor="end" style="fill:#FF5500">▲ BOTTLENECK</text>';
    out += nodeText(step, W/2, y+nodeH/2+6, "middle");
    out += '</g>';
  });
  out += '</svg>';
  return out;
}
function tcaDiagram(steps){
  var W = 360, H = 360, cx = 180, cy = 180, R = 128, r = 40;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="クエン酸回路 円形図">';
  out += '<circle cx="'+cx+'" cy="'+cy+'" r="'+R+'" fill="none" stroke="#D0D0C8" stroke-width="1.5" stroke-dasharray="4 4"/>';
  steps.forEach(function(step,i){
    var a1 = -Math.PI/2 + i*(Math.PI*2/8);
    var a2 = -Math.PI/2 + (i+1)*(Math.PI*2/8);
    var am = (a1+a2)/2;
    var ax = cx + R*Math.cos(am), ay = cy + R*Math.sin(am);
    var bn = stepBottleneck(step) || stepBottleneck(steps[(i+1)%8]);
    var cls = bn ? " bottleneck" : "";
    /* tangent arrowhead */
    var tx = -Math.sin(am), ty = Math.cos(am);
    var px = Math.cos(am), py = Math.sin(am);
    out += '<path class="arrow-head'+cls+'" d="M'+(ax+tx*8)+' '+(ay+ty*8)+' L'+(ax-tx*6+px*5)+' '+(ay-ty*6+py*5)+' L'+(ax-tx*6-px*5)+' '+(ay-ty*6-py*5)+' Z"/>';
  });
  out += '<text class="center-label" x="'+cx+'" y="'+(cy-16)+'" text-anchor="middle">TURNS</text>';
  out += '<text class="center-value" x="'+cx+'" y="'+(cy+8)+'" text-anchor="middle">2.0</text>';
  out += '<text class="center-label" x="'+cx+'" y="'+(cy+28)+'" text-anchor="middle">/ GLUCOSE</text>';
  steps.forEach(function(step,i){
    var a = -Math.PI/2 + i*(Math.PI*2/8);
    var x = cx + R*Math.cos(a), y = cy + R*Math.sin(a);
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
    out += '<text class="n-num" x="'+x+'" y="'+(y-r+13)+'" text-anchor="middle">'+step.num+'</text>';
    var main = state.resolution==="simple" ? step.product : step.product;
    var lines = wrapText(main, 7);
    lines.forEach(function(line,j){
      out += '<text class="n-main" x="'+x+'" y="'+(y-4+(j-(lines.length-1)/2)*15)+'" text-anchor="middle" dominant-baseline="middle" font-size="11.5">'+esc(line)+'</text>';
    });
    var sub = "";
    if(state.resolution==="detail") sub = step.energy;
    else if(step.cofactors.length) sub = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join("·");
    if(sub) out += '<text class="n-energy" x="'+x+'" y="'+(y+r-12)+'" text-anchor="middle">'+esc(sub)+'</text>';
    out += '</g>';
  });
  out += '</svg>';
  return out;
}
function pdhDiagram(steps){
  var step = steps[0];
  var bn = stepBottleneck(step);
  var W = 360, H = 300;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="PDHリンク反応">';
  out += '<rect class="membrane" x="8" y="8" width="'+(W-16)+'" height="'+(H-16)+'" rx="10"/>';
  out += '<text class="center-label" x="'+(W/2)+'" y="34" text-anchor="middle">MITOCHONDRIA / MATRIX</text>';
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="48" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="70" text-anchor="middle" dominant-baseline="middle">ピルビン酸 ×2</text></g>';
  out += arrowV(W/2, 94, 122, bn);
  out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="PDH複合体">';
  out += '<rect x="45" y="124" width="270" height="72" rx="6"/>';
  out += '<text class="n-num" x="58" y="142">GATE / PDH COMPLEX</text>';
  if(bn) out += '<text class="n-num" x="302" y="142" text-anchor="end" style="fill:#FF5500">▲ BOTTLENECK</text>';
  out += '<text class="n-main" x="'+(W/2)+'" y="162" text-anchor="middle" font-size="15">PDH複合体</text>';
  var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
  out += '<text class="n-energy" x="'+(W/2)+'" y="183" text-anchor="middle">'+esc(state.resolution==="simple" ? step.energy : syms)+'</text>';
  out += '</g>';
  out += arrowV(W/2, 198, 226, bn);
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="228" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="250" text-anchor="middle" dominant-baseline="middle">アセチルCoA ×2</text></g>';
  out += '</svg>';
  return out;
}

function renderPhaseTabs(){
  $("phaseTabs").innerHTML = D.phases.map(function(p){
    var bn = stepsOf(p.id).some(stepBottleneck);
    return '<button type="button" role="tab" class="phase-tab'+(state.phase===p.id?" is-active":"")+(bn?" has-bottleneck":"")+'" data-phase="'+p.id+'" aria-selected="'+(state.phase===p.id)+'">' +
      '<span class="p-dot"></span><span class="p-num mono">'+p.num+' '+p.en+'</span><span class="p-name">'+p.name+'</span></button>';
  }).join("");
}
function renderDiagram(){
  var phase = phaseById(state.phase);
  var steps = stepsOf(state.phase);
  $("phaseInfo").innerHTML =
    '<div class="ph-title">'+esc(phase.name)+'</div>' +
    '<div class="ph-meta mono">'+esc(phase.en)+' / '+esc(phase.place)+'</div>' +
    '<p class="ph-summary">'+esc(phase.summary)+'</p>' +
    '<span class="ph-yield mono">'+esc(phase.yieldText)+'</span>';
  var html;
  if(state.phase==="tca") html = tcaDiagram(steps);
  else if(state.phase==="pdh") html = pdhDiagram(steps);
  else if(state.phase==="etc") html = linearDiagram(steps, {membrane:true});
  else html = linearDiagram(steps, {});
  $("diagramWrap").innerHTML = html;
  Array.prototype.forEach.call($("diagramWrap").querySelectorAll(".node"), function(node){
    node.addEventListener("click", function(){ openDetail(node.getAttribute("data-step")); });
    node.addEventListener("keydown", function(e){
      if(e.key==="Enter" || e.key===" "){ e.preventDefault(); openDetail(node.getAttribute("data-step")); }
    });
  });
}
function renderResolution(){
  Array.prototype.forEach.call($("resolutionToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-res")===state.resolution);
  });
}

/* ---------- Cofactor matrix ---------- */
function renderMatrix(){
  var toggles = D.cofactors.filter(function(c){return c.toggle;});
  $("cofactorGrid").innerHTML = toggles.map(function(c){
    var on = state.cofactors[c.id];
    return '<button type="button" class="cofactor-cell '+(on?"is-on":"is-off")+'" data-cofactor="'+c.id+'" aria-pressed="'+on+'" aria-label="'+esc(c.name)+' '+(on?"ON":"OFF")+'">' +
      '<span class="cf-symbol">'+esc(c.symbol)+'</span>' +
      '<span class="cf-name">'+esc(c.name)+'<br><span class="cf-state">'+(on?"ON":"OFF")+'</span></span>' +
      '<span class="switch" aria-hidden="true"></span></button>';
  }).join("");
  Array.prototype.forEach.call($("cofactorGrid").querySelectorAll("[data-cofactor]"), function(btn){
    btn.addEventListener("click", function(){
      var id = btn.getAttribute("data-cofactor");
      state.cofactors[id] = !state.cofactors[id];
      save(); refreshSimulation();
    });
  });
}
function refreshSimulation(){
  renderMeter(); renderPhaseTabs(); renderDiagram(); renderMatrix(); renderCofactorCards();
}

/* ---------- Detail sheet ---------- */
var lastFocus = null;
function openDetail(stepId){
  var step = stepById(stepId);
  if(!step) return;
  var phase = phaseById(step.phase);
  var chips = step.cofactors.length
    ? step.cofactors.map(function(id){
        var c = cofactorById(id);
        var off = isOff(id);
        return '<span class="cf-chip'+(off?" off":"")+'">'+esc(c.symbol)+(off?" OFF":"")+'</span>';
      }).join("")
    : '<span class="cf-chip">なし</span>';
  var title = step.label ? esc(step.label) : esc(step.substrate)+' <span class="arrow-txt">→</span> '+esc(step.product);
  $("detailContent").innerHTML =
    '<div class="detail-phase">'+esc(phase.num+" "+phase.en+" / "+phase.place)+'</div>' +
    '<div class="detail-title">'+title+'</div>' +
    '<p class="detail-enzyme">'+esc(step.enzyme)+'</p>' +
    '<div class="detail-grid">' +
      '<div class="detail-cell"><h3>SUBSTRATE → PRODUCT</h3><p>'+esc(step.substrate)+' → '+esc(step.product)+'</p></div>' +
      '<div class="detail-cell"><h3>ENERGY</h3><p>'+esc(step.energy)+'</p></div>' +
      '<div class="detail-cell" style="grid-column:1/-1"><h3>COFACTORS</h3><div class="cf-chips">'+chips+'</div></div>' +
    '</div>' +
    '<div class="detail-feeling"><h3>WHEN STALLED / 滞ったときの体感</h3>'+esc(step.feeling)+'</div>';
  lastFocus = document.activeElement;
  $("sheetBackdrop").hidden = false;
  $("detailSheet").hidden = false;
  $("sheetClose").focus();
}
function closeDetail(){
  $("sheetBackdrop").hidden = true;
  $("detailSheet").hidden = true;
  if(lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ---------- Cofactors tab ---------- */
function renderCofactorCards(){
  $("cofactorCards").innerHTML = D.cofactors.map(function(c){
    var steps = D.steps.filter(function(s){return s.cofactors.indexOf(c.id)>=0;});
    var off = c.toggle && !state.cofactors[c.id];
    var stateTxt = c.toggle ? (off ? "OFF" : "ON") : "REF";
    var chips = steps.map(function(s){
      var ph = phaseById(s.phase);
      var name = s.label || (s.substrate+" → "+s.product);
      return '<button type="button" class="step-chip" data-jump="'+s.id+'"><span class="chip-phase">'+esc(ph.name)+'</span>'+esc(name)+'</button>';
    }).join("");
    return '<article class="cf-card'+(off?" is-off":"")+'">' +
      '<div class="cf-card-head"><span class="sym">'+esc(c.symbol)+'</span><span class="nm">'+esc(c.name)+'</span>' +
      '<span class="kind">'+esc(c.kind)+'</span><span class="state">'+stateTxt+'</span></div>' +
      '<div class="cf-sec"><h3>ROLE / 役割</h3><p>'+esc(c.role)+'</p></div>' +
      '<div class="cf-sec"><h3>STEPS / 関与する全ステップ（'+steps.length+'）</h3><div class="step-chips">'+chips+'</div></div>' +
      '<div class="cf-sec"><h3>BOTTLENECK / 欠乏時の挙動</h3><p>'+esc(c.bottleneck)+'</p></div>' +
      '<div class="cf-sec"><h3>SIGNALS / 関連する体感サイン</h3><p>'+esc(c.signs)+'</p></div>' +
      '</article>';
  }).join("");
  Array.prototype.forEach.call($("cofactorCards").querySelectorAll("[data-jump]"), function(btn){
    btn.addEventListener("click", function(){
      var step = stepById(btn.getAttribute("data-jump"));
      state.phase = step.phase; save();
      switchTab("circuit");
      renderPhaseTabs(); renderDiagram();
      openDetail(step.id);
    });
  });
}

/* ---------- Pathways tab ---------- */
function renderFuel(){
  Array.prototype.forEach.call($("fuelToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-fuel")===state.fuel);
  });
  var html;
  if(state.fuel==="glucose"){
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">グルコース</div><div class="rb-sub">食事・グリコーゲン由来</div></div><div class="rb-yield">START</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">解糖系</div><div class="rb-sub">細胞質基質</div></div><div class="rb-yield">ATP +2<br>NADH +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">B1・B2・B3・B5・α-LA・Mg</div></div><div class="rb-yield">NADH +2</div></div>' +
      '<div class="route-arrow hot">↓ アセチルCoA ×2</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路 ×2周</div><div class="rb-sub">マトリックス</div></div><div class="rb-yield">ATP +2<br>NADH +6 / FADH₂ +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系</div><div class="rb-sub">内膜</div></div><div class="rb-yield">ATP 約26〜28</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>糖質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">約30〜32 / グルコース</td></tr>' +
    '<tr><td>速度</td><td>速い。解糖系は酸素なしでも回る</td></tr>' +
    '<tr><td>弱点</td><td>PDHの関所（B1等）と乳酸の蓄積</td></tr></table>';
  } else {
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">脂肪酸／ケトン体</div><div class="rb-sub">脂肪組織・肝臓由来</div></div><div class="rb-yield">START</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">解糖系</div><div class="rb-sub">スキップ</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">スキップ（B1の関所を通らない）</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-arrow hot">↓ β酸化 / ケトン体分解</div>' +
      '<div class="route-box"><div><div class="rb-name">アセチルCoA</div><div class="rb-sub">β酸化1周ごとに NADH・FADH₂ も生成</div></div><div class="rb-yield">大量供給</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路</div><div class="rb-sub">マトリックス</div></div><div class="rb-yield">ATP +1 / 周<br>NADH +3 / FADH₂ +1</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系</div><div class="rb-sub">内膜（酸素必須）</div></div><div class="rb-yield">ATP の大半</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>脂質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">パルミチン酸1分子で約106 ATP（概算）</td></tr>' +
    '<tr><td>速度</td><td>遅い。酸素が必須で、立ち上がりに時間がかかる</td></tr>' +
    '<tr><td>弱点</td><td>B2・Fe・CoQ10など電子伝達系側の補因子</td></tr></table>' +
    '<p class="note-text" style="margin-top:10px">脂質モードは解糖系とPDHをスキップしてアセチルCoAへ直接入るため、B1の関所の影響を受けにくい一方、電子伝達系への依存度が上がります。</p>';
  }
  $("fuelView").innerHTML = html;
}
function renderPresets(){
  $("presetGrid").innerHTML = D.presets.map(function(p){
    return '<button type="button" class="preset-btn'+(state.preset===p.id?" is-active":"")+'" data-preset="'+p.id+'">' +
      '<span class="pr-en">'+p.en+'</span><span class="pr-name">'+p.name+'</span></button>';
  }).join("");
  Array.prototype.forEach.call($("presetGrid").querySelectorAll("[data-preset]"), function(btn){
    btn.addEventListener("click", function(){
      state.preset = btn.getAttribute("data-preset"); save(); renderPresets();
    });
  });
  var p = D.presets.filter(function(x){return x.id===state.preset;})[0] || D.presets[0];
  var bars = D.phases.map(function(ph){
    var v = p.bars[ph.id];
    return '<div class="util-row"><span class="u-name">'+esc(ph.name)+'</span>' +
      '<span class="util-track"><span class="util-fill'+(v>=85?" hot":"")+'" style="width:'+v+'%"></span></span>' +
      '<span class="u-val">'+v+'%</span></div>';
  }).join("");
  $("presetView").innerHTML =
    '<div class="preset-meta"><span class="meta-chip">燃料：'+esc(p.fuel)+'</span>' +
    '<span class="meta-chip'+(p.lactate==="高"?" hot":"")+'">乳酸：'+esc(p.lactate)+'</span></div>' +
    bars + '<p class="preset-note">'+esc(p.note)+'</p>';
}

/* ---------- Quiz ---------- */
function quizCorrectCount(){
  return state.quiz.answers.filter(function(a,i){ return a === D.quiz[i].answer; }).length;
}
function renderQuiz(){
  var q = state.quiz;
  var total = D.quiz.length;
  var answered = q.answers.length;
  var correct = quizCorrectCount();
  $("quizScore").textContent = answered ? ("SCORE " + correct + "/" + answered + (q.best!==null ? "  BEST " + q.best + "/" + total : "")) : (q.best!==null ? "BEST " + q.best + "/" + total : "");
  var progress = D.quiz.map(function(_,i){
    var cls = "";
    if(i < answered) cls = q.answers[i]===D.quiz[i].answer ? "done" : "wrong";
    return '<i class="'+cls+'"></i>';
  }).join("");
  if(q.finished || q.index >= total){
    var pct = Math.round(correct/total*100);
    $("quizView").innerHTML =
      '<div class="quiz-progress">'+progress+'</div>' +
      '<div class="quiz-result"><div class="quiz-qnum">RESULT</div>' +
      '<div class="big">'+correct+' / '+total+'</div>' +
      '<p class="sub">正答率 '+pct+'%'+(q.best!==null ? '（ベスト '+q.best+'/'+total+'）' : '')+'</p></div>' +
      '<button type="button" class="quiz-next" id="quizRetry">もう一度挑戦する</button>';
    $("quizRetry").addEventListener("click", function(){
      state.quiz.index = 0; state.quiz.answers = []; state.quiz.finished = false;
      save(); renderQuiz();
    });
    return;
  }
  var item = D.quiz[q.index];
  var chosen = q.answers[q.index];
  var keys = ["A","B","C","D"];
  var opts = item.options.map(function(opt,i){
    var cls = "";
    if(chosen !== undefined){
      if(i === item.answer) cls = " is-correct";
      else if(i === chosen) cls = " is-wrong";
    }
    return '<button type="button" class="quiz-option'+cls+'" data-opt="'+i+'"'+(chosen!==undefined?" disabled":"")+'>' +
      '<span class="opt-key">'+keys[i]+'</span><span>'+esc(opt)+'</span></button>';
  }).join("");
  var explain = "";
  if(chosen !== undefined){
    var ok = chosen === item.answer;
    explain = '<div class="quiz-explain"><span class="verdict'+(ok?"":" bad")+'">'+(ok?"CORRECT / 正解":"WRONG / 不正解")+'</span>'+esc(item.explain)+'</div>' +
      '<button type="button" class="quiz-next" id="quizNext">'+(q.index+1>=total ? "結果を見る" : "次の問題へ")+'</button>';
  }
  $("quizView").innerHTML =
    '<div class="quiz-progress">'+progress+'</div>' +
    '<div class="quiz-qnum">QUESTION '+(q.index+1)+' / '+total+'</div>' +
    '<p class="quiz-question">'+esc(item.q)+'</p>' +
    '<div class="quiz-options">'+opts+'</div>' + explain;
  Array.prototype.forEach.call($("quizView").querySelectorAll("[data-opt]"), function(btn){
    btn.addEventListener("click", function(){
      if(state.quiz.answers[state.quiz.index] !== undefined) return;
      state.quiz.answers[state.quiz.index] = Number(btn.getAttribute("data-opt"));
      save(); renderQuiz();
    });
  });
  var next = $("quizNext");
  if(next) next.addEventListener("click", function(){
    if(state.quiz.index+1 >= total){
      state.quiz.finished = true;
      state.quiz.plays = (state.quiz.plays||0) + 1;
      var c = quizCorrectCount();
      if(state.quiz.best===null || c > state.quiz.best) state.quiz.best = c;
    } else {
      state.quiz.index += 1;
    }
    save(); renderQuiz();
  });
}

/* ---------- Tabs ---------- */
function switchTab(tab){
  state.tab = tab;
  ["circuit","cofactors","pathways","lab"].forEach(function(t){
    $("panel-"+t).hidden = t !== tab;
  });
  Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-tab")===tab);
  });
  window.scrollTo(0,0);
}

/* ---------- Wire up ---------- */
Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
  b.addEventListener("click", function(){ switchTab(b.getAttribute("data-tab")); });
});
$("phaseTabs").addEventListener("click", function(e){
  var btn = e.target.closest("[data-phase]");
  if(!btn) return;
  state.phase = btn.getAttribute("data-phase"); save();
  renderPhaseTabs(); renderDiagram();
});
$("resolutionToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-res]");
  if(!btn) return;
  state.resolution = btn.getAttribute("data-res"); save();
  renderResolution(); renderDiagram();
});
$("cofactorAllOn").addEventListener("click", function(){
  for(var k in state.cofactors) state.cofactors[k] = true;
  save(); refreshSimulation();
});
$("fuelToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-fuel]");
  if(!btn) return;
  state.fuel = btn.getAttribute("data-fuel"); save(); renderFuel();
});
$("quizReset").addEventListener("click", function(){
  state.quiz = {index:0, answers:[], finished:false, best:null, plays:0};
  save(); renderQuiz();
});
$("sheetClose").addEventListener("click", closeDetail);
$("sheetBackdrop").addEventListener("click", closeDetail);
document.addEventListener("keydown", function(e){
  if(e.key==="Escape" && !$("detailSheet").hidden) closeDetail();
});

/* ---------- Init ---------- */
renderResolution();
refreshSimulation();
renderFuel();
renderPresets();
renderQuiz();
switchTab("circuit");

if("serviceWorker" in navigator){
  window.addEventListener("load", function(){
    navigator.serviceWorker.register("./sw.js").catch(function(){});
  });
}
})();
