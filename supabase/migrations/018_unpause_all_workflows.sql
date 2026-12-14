-- =============================================================================
-- Migration 018: Unpause all workflows
-- Resets is_paused = false and status = 'Active' for all registered workflows
-- that may have been paused by an emergency stop or incorrect initial state.
-- =============================================================================

UPDATE workflows
SET
  is_paused = false,
  status    = 'Active'
WHERE is_paused = true
   OR status = 'Paused';
