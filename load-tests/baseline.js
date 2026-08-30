import { arrivalRateOptions, sendMessage, summaryFor } from "./lib/http.js";
import { profiles } from "./profiles.js";

const profile = profiles.baseline;
export const options = arrivalRateOptions(profile);
export default sendMessage;
export const handleSummary = summaryFor(profile);

