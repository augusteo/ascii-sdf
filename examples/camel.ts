import { mount } from "../src/mount";
import { camelPlow, camelCamera } from "../src/camel-plow";
mount(document.querySelector("pre")!, camelPlow(), camelCamera());
