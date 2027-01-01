/* Dawn Offline v1, page half: registers the site's own /sw.js once the page has loaded, so saving never slows the first view.
 * <script src="https://dawnstudio.app/lib/dawn-offline/v1/dawn-offline.js" defer></script>   Docs: lib/README.md
 */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  // updateViaCache none: a fix in the shared file reaches every site on the next visit.
  var go = function () { navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function (e) { console.warn('dawn-offline: ' + e.message); }); };
  if (document.readyState === 'complete') go(); else addEventListener('load', go);
})();
