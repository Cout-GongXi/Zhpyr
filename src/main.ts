import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import "./styles/app.css";
import "@zphyr/atomic-editor/styles.css";

createApp(App).use(createPinia()).mount("#app");
