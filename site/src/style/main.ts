import { mount } from "svelte";
import "../tokens.css";
import "../app.css";
import StylePage from "./StylePage.svelte";

mount(StylePage, { target: document.getElementById("app")! });
