const get = (id) => document.getElementById(id);
for (const pass of document.querySelectorAll(".pass")) {
  pass.onpointermove = (e) => {
    if (
      e.pointerType !== "mouse" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const rect = pass.parentElement.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    pass.style.transform =
      "perspective(1100px) translateY(-6px) rotateX(" +
      -20 * y +
      "deg) rotateY(" +
      22 * x +
      "deg) scale(1.025)";
  };
  pass.onpointerleave = pass.onpointercancel = () =>
    (pass.style.transform = "");
}
const menu = document.querySelector(".menu");
const header = document.querySelector("header");
function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  menu.textContent = open ? "Close ×" : "Menu +";
}
menu.onclick = () => setMenu(menu.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menu.focus();
  }
});
const links = [...document.querySelectorAll("#links a")];
function syncNav() {
  header.classList.toggle("scrolled", scrollY > 70);
  for (const link of links) {
    const rect = document.querySelector(link.hash).getBoundingClientRect();
    if (rect.top <= 120 && rect.bottom > 120)
      link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
syncNav();
window.addEventListener("scroll", syncNav, { passive: true });
const deadline = Date.parse("2027-01-23T00:00:00-05:00");
const digits = document.querySelectorAll(".clock b");
function tick() {
  const left = Math.ceil((deadline - Date.now()) / 1000);
  if (left <= 0) {
    document.body.classList.add("closed");
    document.querySelector(".deadline strong").textContent =
      "February applications closed.";
    get("apply").hidden = true;
    clearInterval(timer);
    return;
  }
  if (left > 7 * 86400) return;
  if (!document.body.classList.contains("last-week")) {
    document.body.classList.add("last-week");
    document.querySelector(".deadline strong").textContent =
      "Applications close in";
    document.querySelector(".deadline time").textContent =
      "January 22 · 11:59 pm ET";
  }
  const values = [
    Math.floor(left / 86400),
    Math.floor(left / 3600) % 24,
    Math.floor(left / 60) % 60,
    left % 60,
  ];
  digits.forEach((node, i) => {
    const value = String(values[i]).padStart(2, "0");
    if (node.textContent !== value) node.textContent = value;
  });
}
const timer = setInterval(tick, 1000);
tick();

// Keep content visible even if animation is unavailable.
if (window.gsap) {
  const motion = gsap.matchMedia();
  motion.add("(prefers-reduced-motion: no-preference)", (context) => {
    gsap.from(".hero .art", { y: 12, scale: .97, duration: .65, ease: "power2.out" });
    context.add("reveal", (element) => {
      gsap.from(element, { rotation: -26, scale: .84, transformOrigin: "50% 50%", duration: .75, ease: "power2.out" });
    });
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        context.reveal(entry.target);
      }
    }, {threshold: .25});
    document.querySelectorAll(".agenda svg, .triad g").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  });
}
