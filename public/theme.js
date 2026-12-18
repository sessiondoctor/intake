(function () {
	// Sets data-theme from the stored choice before first paint. Same key and meaning as the website: nothing stored is System.
	try {
		var stored = localStorage.getItem("sd-theme");
		if (stored === "light" || stored === "dark") document.documentElement.setAttribute("data-theme", stored);
	} catch (e) {
		// storage off: System
	}
})();
