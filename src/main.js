import Vue from "vue";
import App from "./App";
import store from "./store";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import "./icons";

Vue.component("font-awesome-icon", FontAwesomeIcon);
Vue.config.productionTip = false;

new Vue({
  render: (h) => h(App),
  store,
}).$mount("#app");
