// Render page frame first on first screen. Enable forms and write events after project validation completes.
async function bootstrap() {
  const notice=document.getElementById("warn");
  document.body.inert=true;
  notice.textContent="正在读取项目数据…";
  notice.classList.remove("hidden");
  try {
    const response=await fetch("./bootstrap",{cache:"no-store"});
    const data=await response.json();
    if(!response.ok)throw new Error(data.errorMessage||"无法读取项目数据");
    notice.classList.add("hidden");
    startPage(data);
    document.body.inert=false;
  } catch(error) {
    notice.textContent=error.message+"。请核对项目和连接后刷新。";
    notice.classList.remove("hidden");
  }
}
bootstrap();
