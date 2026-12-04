import { z } from "zod";

const text = max => z.string().trim().min(1).max(max);
export const chartSchema = z.strictObject({
  title: text(100),
  subtitle: text(160),
  type: z.enum(["bar", "line"]),
  unit: text(45),
  sourceLabel: text(100),
  source: z.url({ protocol: /^https$/ }).max(500).refine(value => {
    const url = new URL(value);
    return !url.username && !url.password;
  }),
  values: z.array(z.strictObject({ label: text(44), value: z.number().gte(-1e12).lte(1e12) })).min(2).max(24),
});
const esc = value => value.replace(/[&<>"']/g, x => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[x]);
export const chartMarkdown = data => `# ${data.title}\n\n${data.subtitle}\n\n${data.values.map(row => `- ${row.label}: ${row.value} ${data.unit}`).join("\n")}\n\nSource: ${data.source}`;

export function chartHtml(data) {
  const payload = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>${esc(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#22201e;background:#f7f5ef;font:16px/1.55 system-ui,sans-serif}
main{max-width:780px;margin:auto;padding:clamp(18px,5vw,48px)}header{background:#1d1b1e;color:white;border-bottom:2px solid #b5503a;padding:.65em 1em;font-weight:650}
h1{line-height:1.12;margin-top:.75em}figure{margin:0}canvas{width:100%;height:300px;background:#fff;border:1px solid #d8d3c8;display:block}
figcaption,details{margin:1em 0}table{border-collapse:collapse;width:100%;background:white}td,th{text-align:left;border-bottom:1px solid #d8d3c8;padding:.45em}.value{text-align:right}
summary,button{cursor:pointer}button{font:inherit;border:1px solid #943d2c;color:#943d2c;background:none;padding:.4em .8em}a{color:#943d2c}
</style><main><header>iPhone AI Agent</header><h1>${esc(data.title)}</h1><p>${esc(data.subtitle)}</p>
<figure><canvas id="chart" aria-label="${esc(data.title)}"></canvas><output id="detail" aria-live="polite"></output>
<figcaption>Source <a href="${esc(data.source)}">${esc(data.sourceLabel)}</a></figcaption></figure>
<details><summary>View data table</summary><table><thead><tr><th>Label</th><th class="value">${esc(data.unit)}</th></tr></thead>
<tbody>${data.values.map(row => `<tr><td>${esc(row.label)}</td><td class="value">${row.value.toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></details>
<button id="download" type="button">Download the PNG</button></main>
<script>
const data=${payload}, canvas=document.getElementById("chart"), detail=document.getElementById("detail");
const number=new Intl.NumberFormat("en-US",{maximumFractionDigits:3});
function draw(target,w,h,download=false){
 target.width=w;target.height=h;
 const g=target.getContext("2d"), left=62, top=download?86:22, bottom=download?h-72:h-48, right=w-16;
 const values=data.values.map(p=>p.value);
 let lo=data.type==="bar"?Math.min(0,...values):Math.min(...values), hi=data.type==="bar"?Math.max(0,...values):Math.max(...values);
 if(lo===hi)hi=lo+1;
 const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top), step=(right-left)/values.length;
 const x=i=>left+step*(i+.5);
 g.fillStyle="#fff";g.fillRect(0,0,w,h);g.font="12px system-ui";g.textAlign="right";
 for(let i=0;i<=4;i++){
  const v=lo+(hi-lo)*i/4,p=y(v);g.strokeStyle="#e0dad0";g.beginPath();g.moveTo(left,p);g.lineTo(right,p);g.stroke();
  g.fillStyle="#625f56";g.fillText(number.format(v),left-6,p+4,left-8);
 }
 if(data.type==="line"){g.beginPath();g.strokeStyle="#943d2c";g.lineWidth=2;values.forEach((v,i)=>i?g.lineTo(x(i),y(v)):g.moveTo(x(i),y(v)));g.stroke();}
 const labelEvery=Math.max(1,Math.ceil(72/step));
 values.forEach((v,i)=>{
  g.fillStyle="#943d2c";
  if(data.type==="bar")g.fillRect(x(i)-step*.29,Math.min(y(0),y(v)),step*.58,Math.max(1,Math.abs(y(v)-y(0))));
  else {g.beginPath();g.arc(x(i),y(v),3.4,0,Math.PI*2);g.fill();}
  g.textAlign="center";g.fillStyle="#22201e";
  if(i%labelEvery===0)g.fillText(data.values[i].label,x(i),bottom+19,Math.max(step*labelEvery-6,30));
  if(download)g.fillText(number.format(v),x(i),y(v)-7,Math.max(step-3,20));
 });
 if(download){
  g.textAlign="left";g.fillStyle="#1d1b1e";g.font="bold 22px system-ui";g.fillText(data.title,22,33,w-44);
  g.font="14px system-ui";g.fillText(data.subtitle,22,58,w-44);
  g.fillText("iPhone AI Agent  •  "+data.sourceLabel,22,h-16,w-44);
 }
 return {left,step};
}
let area;
function redraw(){area=draw(canvas,Math.max(240,Math.round(canvas.clientWidth)),300);}
new ResizeObserver(redraw).observe(canvas);redraw();
function inspect(event){const index=Math.floor((event.clientX-canvas.getBoundingClientRect().left-area.left)/area.step);
 const row=data.values[index];detail.textContent=row?row.label+" — "+number.format(row.value)+" "+data.unit:"";}
canvas.addEventListener("pointermove",inspect);canvas.addEventListener("pointerdown",inspect);
document.getElementById("download").onclick=()=>{
 const image=document.createElement("canvas");draw(image,Math.max(850,data.values.length*60),430,true);
 const a=document.createElement("a");a.href=image.toDataURL("image/png");a.download="aa-data-visualization.png";a.click();
};
</script></html>`;
}
