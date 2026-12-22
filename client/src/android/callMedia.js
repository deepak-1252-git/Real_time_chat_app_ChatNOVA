import { Capacitor, registerPlugin } from "@capacitor/core";
import { android } from "./bridge";

export const hasCallMedia = android && Capacitor.isPluginAvailable("CallMedia");
export const callMedia = registerPlugin("CallMedia");
