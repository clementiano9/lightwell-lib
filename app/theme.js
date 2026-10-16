(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem("lw-theme");
    if (theme === "light" || theme === "dark") root.setAttribute("data-theme", theme);
    if (localStorage.getItem("lw-motion") === "reduce") root.setAttribute("data-motion", "reduce");
  } catch (e) {}
})();
