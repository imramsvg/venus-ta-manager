window.__BOOT = {
  ok: true, now: '2026-12-05 18:10:00', today: '2026-12-05', via: 'personal-link',
  employee: { name: 'Ramachandran', email: 'iamramachandransvg@gmail.com', role: 'technical_head', designation: 'Technical Head', admin: false, superAdmin: true, accounts: false, teamSize: 0 },
  settings: { BIKE_RATE_PER_KM: 5, CAR_RATE_PER_KM: 10, TAXI_WARN_ABOVE: 1000, AUTO_WARN_ABOVE: 500, MAX_TRIPS: 10, CLOCK_SKEW_MINUTES: 15, LATE_SYNC_HOURS: 12, LATE_APPROVAL_HOURS: 12, EMAIL_MODE: 'DRY_RUN', PHOTO_MAX_HOURS: 2, GMAP_KM_TOLERANCE_PCT: 25, GMAP_KM_MIN_ABS: 5 },
  rates: { Bike: 5, Car: 10 }, modes: ['Bike', 'Car', 'Auto', 'Taxi', 'Bus', 'Train', 'Flight'],
  customers: [{ id: 'CU-1', name: 'Akola Dal Mill', place: 'Akola', phone: '9443300001', email: '' }, { id: 'CU-2', name: 'Jalna Factory', place: 'Jalna', phone: '', email: '' }],
  pendingTrip: null, todayTripCount: 3, lateApproval: null,
  todayTrips: [
    { clientId: 'a', submissionId: 'VX-1', date: '2026-12-05', mode: 'Bike', from: 'Akola lodge', to: 'Akola Dal Mill', amount: 200, km: 40, customer: 'Akola Dal Mill', capturedAt: '2026-12-05 09:15:00', status: 'PENDING' },
    { clientId: 'b', submissionId: 'VX-2', date: '2026-12-05', mode: 'Auto', from: 'Mill', to: 'Stand', amount: 180, customer: 'Akola Dal Mill', capturedAt: '2026-12-05 11:40:00', status: 'PENDING' },
    { clientId: 'c', submissionId: 'VX-3', date: '2026-12-05', mode: 'Taxi', from: 'Stand', to: 'Customer office', amount: 1250, customer: 'Jalna Factory', capturedAt: '2026-12-05 14:05:00', status: 'PENDING' }
  ],
  recent: [
    { date: '2026-12-05', total: 1630, trips: 3, km: 40, status: 'PENDING' },
    { date: '2026-12-04', total: 845, trips: 2, km: 32, status: 'APPROVED' }
  ]
};
window.__PENDING = { vehicle: 'Bike', date: '2026-12-05', startedAt: '2026-12-05 16:40:10', openingOdo: 12480, destination: 'Jalna factory', startLocation: 'Akola lodge', startGps: { lat: 20.70221, lng: 77.00811, acc: 12 }, openingPhotoUrl: 'u', openingPhotoId: 'i' };
