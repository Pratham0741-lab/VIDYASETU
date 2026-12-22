/**
 * States and districts offered at registration.
 *
 * The api is the authority (backend/api/src/common/place-names.ts): it
 * normalises every name and, for Jharkhand, refuses a district that is not on
 * this list. The list is repeated here so the form can offer a dropdown
 * without a request; keep the two in step. Registration is open to
 * Jharkhand, the pilot state.
 */
export const DISTRICTS_BY_STATE: Readonly<Record<string, readonly string[]>> = {
  Jharkhand: [
    "Bokaro", "Chatra", "Deoghar", "Dhanbad", "Dumka", "East Singhbhum", "Garhwa", "Giridih",
    "Godda", "Gumla", "Hazaribagh", "Jamtara", "Khunti", "Koderma", "Latehar", "Lohardaga",
    "Pakur", "Palamu", "Ramgarh", "Ranchi", "Sahebganj", "Seraikela Kharsawan", "Simdega",
    "West Singhbhum",
  ],
};

export const STATES = Object.keys(DISTRICTS_BY_STATE);
