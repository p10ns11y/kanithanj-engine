// Prototype placeholder only (synthetic, KSP-55 round). The fixture's pick rows carry no scores yet, so the page
// lays these three layers onto them as if the core had sent them. The view code never computes any of this.
export const LAYERS: Record<string, any> = {
  j1: { preference: { score: 0.78, coverage: 1, factors_used: ['flow', 'si_wave', 'spacex_path', 'role_fit', 'city', 'freshness', 'us_origin'], unknown_factors: [] },
    general: { score: 0.71, coverage: 0.6, factors_used: ['skill_match', 'niche_fit', 'location_visa', 'hire_likelihood'], unknown_factors: ['comp_stability', 'growth', 'culture'] },
    combined: { score: 0.745, coverage: 0.8, factors_used: ['preference.flow', 'general.skill_match'] } },
  j2: { thin: true, preference: { score: 0.64, coverage: 0.94, factors_used: ['role_fit', 'flow', 'freshness'], unknown_factors: ['city'] },
    general: { score: 0.52, coverage: 0.25, factors_used: ['hire_likelihood'], unknown_factors: ['skill_match', 'niche_fit', 'comp_stability', 'growth', 'process_cost', 'culture'] },
    combined: { score: 0.58, coverage: 0.6, factors_used: ['preference.role_fit', 'general.hire_likelihood'] } },
  j3: { work_rights: 'pending_remote_eligibility', preference: { score: 0.7, coverage: 0.97, factors_used: ['role_fit', 'spacex_path'], unknown_factors: [] },
    general: { score: 0.57, coverage: 0.42, factors_used: ['niche_fit', 'location_visa'], unknown_factors: ['skill_match', 'growth'] },
    combined: { score: 0.635, coverage: 0.7, factors_used: ['preference.role_fit', 'general.location_visa'] } },
  j4: { vetoed: true, preference: { score: 0.66, coverage: 0.9, factors_used: ['role_fit'], unknown_factors: ['flow'] },
    general: { score: 0, coverage: 0.3, factors_used: ['culture'], unknown_factors: ['skill_match'] },
    combined: { score: 0, coverage: 0.6, factors_used: ['preference.role_fit', 'general.culture'] } },
};
