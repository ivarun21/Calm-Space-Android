/**
 * Active SOS ki EK hi definition har jagah: student_locations ki
 * woh row jo status 'active' hai AUR is_emergency true hai.
 *
 * Pehle Moderation ke Location badge par saari active location
 * (aam location share bhi) gini jaati thi, jabki Overview ke
 * Emergency card par sirf active emergency — isliye dono number
 * alag dikhte the. Badge, Overview aur Location screen ki
 * emergency list teeno ab yahi filter lagate hain, isliye teeno
 * ka SOS number ek hi hai. Aam (non-emergency) location share
 * Location list mein pehle ki tarah dikhta rahega; woh SOS
 * ginti mein nahi aata.
 */
export function applyActiveSosFilter(query: any): any {
  return query.eq('status', 'active').eq('is_emergency', true);
}
