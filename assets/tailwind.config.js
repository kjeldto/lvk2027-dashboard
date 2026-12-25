// De kleuren zijn variabelen (zie tailwind.input.css), zodat de donkere modus alleen andere waarden invult.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const scale = (name, steps) => Object.fromEntries(steps.map((s) => [s, v(`${name}-${s}`)]));
module.exports = {
  darkMode: "class",
  content: ["./index.html", "./assets/app.js"],
  theme: {
    extend: {
      colors: {
        surface: v("surface"),
        danger: v("danger"),
        slate: scale("slate", [50, 100, 200, 300, 400, 500, 600, 700, 900]),
        amber: scale("amber", [50, 100, 200, 700, 800, 900]),
        green: { 800: v("green-800") }
      }
    }
  }
};
