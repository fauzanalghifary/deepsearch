export interface LocationHints {
  latitude?: string;
  longitude?: string;
  city?: string;
  country?: string;
}

export function getLocationPromptFromHints(locationHints: LocationHints): string {
  const { latitude, longitude, city, country } = locationHints;
  
  if (!latitude && !longitude && !city && !country) {
    return "";
  }

  return `**User Location Context:**
- Latitude: ${latitude || 'Unknown'}
- Longitude: ${longitude || 'Unknown'}
- City: ${city || 'Unknown'}
- Country: ${country || 'Unknown'}

When the user asks location-based questions like "restaurants near me", "weather here", or "local events", use this location information to provide relevant results.

`;
}