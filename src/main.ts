import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import "./styles/app.css";
import "./editor/typora-mode/typora-mode.css";

createApp(App).use(createPinia()).mount("#app");
