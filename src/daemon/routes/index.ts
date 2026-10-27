import type { Route } from "../http.ts";
import { routes as assets } from "./assets.ts";
import { routes as clips } from "./clips.ts";
import { routes as config } from "./config.ts";
import { routes as digest } from "./digest.ts";
import { routes as doctor } from "./doctor.ts";
import { routes as feedback } from "./feedback.ts";
import { routes as health } from "./health.ts";
import { routes as patch } from "./patch.ts";
import { routes as search } from "./search.ts";
import { routes as sheets } from "./sheets.ts";
import { routes as shelf } from "./shelf.ts";
import { routes as strips } from "./strips.ts";
import { routes as sweep } from "./sweep.ts";

export const allRoutes: Route[] = [...health, ...clips, ...search, ...digest, ...sheets, ...feedback, ...strips, ...shelf, ...sweep, ...patch, ...assets, ...doctor, ...config];
