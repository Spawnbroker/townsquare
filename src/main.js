import { createApp } from "vue";
import App from "./App";
import store from "./store";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import "./icons";

createApp(App)
  .use(store)
  .component("font-awesome-icon", FontAwesomeIcon)
  .mount("#root");
