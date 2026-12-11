export const TENANT_ROLES = ['Admin / Owner', 'Head Bar', 'Bar', 'Central', 'Purchasing', 'Owner'];
export const TENANT_ASSIGNABLE_ROLES = [
  ['Admin / Owner', 'Owner'],
  ['Head Bar', 'Head Bar'],
  ['Bar', 'Bar'],
  ['Central', 'Central'],
  ['Purchasing', 'Purchasing'],
];

export function resolveInternalRole(user) {
  const role = String(user?.role || '').trim().toLowerCase();
  const subRole = String(user?.sub_role || '').trim().toLowerCase().replaceAll('_', ' ');
  if (['super admin', 'superadmin', 'super_admin'].includes(role)) return 'Super Admin';
  if (['owner', 'admin', 'admin / owner', 'admin  owner'].includes(role)) return 'Admin / Owner';
  if (role === 'head bar' || (['bar', 'barista'].includes(role) && subRole === 'head bar')) return 'Head Bar';
  if (['bar', 'barista', 'rekan bar'].includes(role)) return 'Bar';
  if (role === 'central') return 'Central';
  if (role === 'purchasing') return 'Purchasing';
  return null;
}

export function canReceiveBranchShipment(user, shipment) {
  return ['Head Bar', 'Bar'].includes(resolveInternalRole(user))
    && Boolean(user?.branch_id) && shipment?.to_branch_id === user.branch_id
    && shipment?.status === 'DISPATCHED';
}
