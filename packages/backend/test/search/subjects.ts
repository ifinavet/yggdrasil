import { z } from "zod";
import data from "./subjects.json";
import { subject } from "./types";

export const SUBJECTS = z.array(subject).parse(data);
