// Only the bundled top-level window may call privileged Electron IPC handlers.
exports.trustedSender = (event, window, expectedURL) => Boolean(
  window && event.sender === window.webContents &&
  event.senderFrame === window.webContents.mainFrame &&
  event.senderFrame?.url === expectedURL
);
/** Server paths the page may ask for through the main process. `storefront` carries the map settings of the shop. */
exports.allowedPath = path => typeof path === 'string' && /^\/(admin|courier|categories|settings|storefront|products|orders|images|p)(\/|\?|$)/.test(path) && !path.includes('..') && !path.includes('//');
