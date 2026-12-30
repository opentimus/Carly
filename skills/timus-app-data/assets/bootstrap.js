// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
// Render page frame first on first screen. Enable forms and write events after project validation completes.
async function bootstrap() {
  const notice=document.getElementById("warn");
  document.body.inert=true;
  notice.textContent="Loading project data…";
  notice.classList.remove("hidden");
  try {
    const response=await fetch("./bootstrap",{cache:"no-store"});
    const data=await response.json();
    if(!response.ok)throw new Error(data.errorMessage||"Unable to load project data");
    notice.classList.add("hidden");
    startPage(data);
    document.body.inert=false;
  } catch(error) {
    notice.textContent=error.message+". Check the project and connection, then refresh.";
    notice.classList.remove("hidden");
  }
}
bootstrap();
