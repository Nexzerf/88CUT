const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('desktop88cut', {
  isDesktop: true,
  platform: process.platform,
});
