import { sendMessage, spikeOptions, summaryFor } from "./lib/http.js";
import { profiles } from "./profiles.js";

const profile = profiles.spike;
export const options = spikeOptions(profile);
export default sendMessage;
export const handleSummary = summaryFor(profile);
