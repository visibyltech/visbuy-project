import React, { useEffect, useState } from 'react';
import { addDoc, collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useVisbuy } from '../context/VisbuyContext';
import { OsusuGroup } from '../types/visbuy';
import {
  Users2,
  Calendar,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Plus,
  ArrowRight,
  MessageSquare,
  Sparkles,
  ChevronRight,
  CreditCard,
  Share2,
} from 'lucide-react';

const getReservedSlots = (group: OsusuGroup): number[] => {
  if (Number(group.maxMembers) === 8) return [1];
  const configured = Array.isArray(group.reservedSlots) ? group.reservedSlots.map(Number).filter((slot) => Number.isInteger(slot) && slot >= 1 && slot <= Number(group.maxMembers)) : [];
  return configured.length === 2 || configured.length === 3 ? configured : [1, 2, 3];
};

export const OsusuHubView: React.FC = () => {
  const {
    osusuGroups,
    currentCountry,
    formatPrice,
    openPaymentModal,
    makeOsusuContribution,
    joinOsusuGroup,
    addNotification,
    openProductDetail,
    setActiveView,
  } = useVisbuy();

  const [activeTab, setActiveTab] = useState<'browse' | 'dashboard'>('browse');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(osusuGroups[0]?.id || '');
  const [isJoinApplicationOpen, setIsJoinApplicationOpen] = useState(false);
  const [applicationFile, setApplicationFile] = useState<File | null>(null);
  const [applicationPosition, setApplicationPosition] = useState<number | null>(null);
  const [applicationBusy, setApplicationBusy] = useState(false);
  const [applicationError, setApplicationError] = useState('');
  const [profileLegalName, setProfileLegalName] = useState('');
  const [applicationAddress, setApplicationAddress] = useState('');
  const [applicationSecondPhone, setApplicationSecondPhone] = useState('');
  const [applicationIdType, setApplicationIdType] = useState('National Identification Number (NIN) slip/card');
  const [nameMatchConfirmed, setNameMatchConfirmed] = useState(false);

  useEffect(() => {
    let active = true;
    const loadProfileName = async () => {
      const user = auth.currentUser;
      if (!user) return;
      try {
        const profile = await getDoc(doc(db, 'users', user.uid));
        const savedName = String(profile.data()?.displayName || user.displayName || '').trim();
        if (active) setProfileLegalName(savedName);
      } catch (error) {
        console.error('Could not load Osusu applicant profile name:', error);
        if (active) setProfileLegalName(String(user.displayName || '').trim());
      }
    };
    void loadProfileName();
    return () => { active = false; };
  }, [isJoinApplicationOpen]);

  const submitJoinApplication = async (event: React.FormEvent) => {
    event.preventDefault(); setApplicationError('');
    const user = auth.currentUser;
    if (!user) { setApplicationError('Please sign in before applying.'); return; }
    if (!selectedGroup || !applicationPosition) { setApplicationError('Select an available Osusu position first.'); return; }
    if (!profileLegalName) { setApplicationError('Add your full legal name to your VISBUY profile before applying.'); return; }
    if (!applicationAddress.trim()) { setApplicationError('Enter your current residential address.'); return; }
    if (!/^\\+?[0-9\\s()-]{7,20}$/.test(applicationSecondPhone.trim())) { setApplicationError('Enter a valid second phone number.'); return; }
    if (!nameMatchConfirmed) { setApplicationError('Confirm that the name on your ID matches your VISBUY profile.'); return; }
    if (!applicationFile) { setApplicationError('Upload a clear photo or PDF of your government-issued ID card.'); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(applicationFile.type) || applicationFile.size > 5 * 1024 * 1024) { setApplicationError('Use a JPEG, PNG, WebP or PDF file up to 5 MB.'); return; }
    setApplicationBusy(true);
    try {
      const token = await user.getIdToken();
      const uploaded = await fetch('/api/osusu/identity/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': applicationFile.type, 'X-File-Name': encodeURIComponent(applicationFile.name), 'X-Osusu-Group': selectedGroup.id }, body: applicationFile });
      const upload = await uploaded.json();
      if (!uploaded.ok || !upload.key) throw new Error(upload.error || 'Your ID card could not be stored securely.');
      await addDoc(collection(db, 'osusuApplications'), { uid: user.uid, email: user.email || '', applicantName: profileLegalName, profileLegalName, address: applicationAddress.trim(), secondPhoneNumber: applicationSecondPhone.trim(), idType: applicationIdType, nameMatchConfirmed: true, groupId: selectedGroup.id, groupTitle: selectedGroup.title, position: applicationPosition, idCardKey: upload.key, status: 'PENDING', submittedAt: new Date().toISOString() });
      setIsJoinApplicationOpen(false); setApplicationFile(null); setApplicationPosition(null); setApplicationAddress(''); setApplicationSecondPhone(''); setNameMatchConfirmed(false);
      window.alert('Your Osusu verification details and ID card have been submitted securely. The VISBUY team will review them before confirming membership.');
    } catch (error) { setApplicationError(error instanceof Error ? error.message : 'Could not submit your Osusu application.'); }
    finally { setApplicationBusy(false); }
  };

  // Show every published recruiting circle. Product-price and product-type filters
  // belong to circle creation, not the customer browse screen.
  const selectedGroup = osusuGroups.find((g) => g.id === selectedGroupId) || osusuGroups[0];
  const availableGroups = osusuGroups.filter((group) => group.status === 'RECRUITING');

  const handleSimulateAlerts = (group: OsusuGroup) => {
    addNotification(
      'WhatsApp & Email Reminders Dispatched',
      `Payment links sent to all ${group.members.length} members of "${group.title}". Cycle #${group.currentCycle} due date verified.`,
      'osusu'
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 md:py-10 space-y-8">
      {/* Hero Header */}
      <div className="bg-gradient-to-r from-[#0030B8] to-[#0047FF] rounded-3xl text-white p-4 sm:p-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-1/3 h-full opacity-15 pointer-events-none">
          <img
            src="/src/assets/images/osusu_group_trust_1793992278732.jpg"
            alt="Osusu Community"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="relative z-10 max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/15 backdrop-blur-md rounded-full text-xs font-semibold text-blue-100">
            <Users2 className="w-3.5 h-3.5 text-blue-200" />
            <span>Digital Osusu & Rotating Group Savings</span>
          </div>

          <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight font-display text-balance">
            Own High-Value Products Together with Osusu.
          </h1>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() => setActiveTab('browse')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'browse'
                  ? 'bg-white text-[#0047FF] shadow-sm'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              Browse Open Circles
            </button>
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-white text-[#0047FF] shadow-sm'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              Active Group Dashboard
            </button>
          </div>
        </div>
      </div>

      {/* VIEW 1: BROWSE OPEN CIRCLES */}
      {activeTab === 'browse' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 font-display">Active Osusu Circles in {currentCountry.name} & Africa</h2>
              <p className="text-xs text-slate-500">Pick an open circle, choose an allocation position, and contribute comfortably.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {availableGroups.map((group) => {
              const reservedSlots = getReservedSlots(group);
              const participantCapacity = group.maxMembers - reservedSlots.length;
              const spacesLeft = Math.max(0, participantCapacity - group.members.length);
              return (
                <div
                  key={group.id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden hover:shadow-lg hover:border-slate-300 transition-all flex flex-col justify-between"
                >
                  <div className="p-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <img
                        src={group.productImage}
                        alt={group.productName}
                        className="w-16 h-16 rounded-xl object-cover bg-slate-100 shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                          {group.purposeType === 'rent' ? 'RENT SAVINGS CIRCLE' : group.frequency.toUpperCase() + ' CIRCLE'}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 truncate font-display">{group.title}</h3>
                        <p className="text-xs text-slate-500 truncate">{group.productName}</p>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="text-slate-400 text-[11px]">Contribution</div>
                        <div className="font-bold text-[#0047FF] font-mono text-sm">
                          {formatPrice(group.contributionPerCycleUSD)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400 text-[11px]">Spaces Left</div>
                        <div className="font-bold text-slate-900">
                          {spacesLeft > 0 ? `${spacesLeft} open` : 'Circle Full (Active)'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400 text-[11px]">Total Members</div>
                        <div className="font-semibold text-slate-700">{group.members.length}/{group.maxMembers} participants</div>
                      </div>
                      <div>
                        <div className="text-slate-400 text-[11px]">Commences</div>
                        <div className="font-semibold text-slate-700">{group.commencementDate}</div>
                      </div>
                    </div>

                    {/* Member Slots Preview */}
                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1.5">Allocation Order Status:</div>
                      <div className="flex items-center gap-1.5">
                        {Array.from({ length: group.maxMembers }).map((_, idx) => {
                          const pos = idx + 1;
                          const member = group.members.find((m) => m.allocationPosition === pos);
                          const reserved = reservedSlots.includes(pos);
                          return (
                            <div
                              key={pos}
                              className={`flex-1 py-1 rounded text-center text-[10px] font-mono font-bold border ${
                                reserved
                                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                                  : member
                                    ? 'bg-blue-50 border-blue-200 text-[#0047FF]'
                                    : 'bg-slate-50 border-slate-200 text-slate-400'
                              }`}
                            >
                              #{pos} {reserved ? 'reserved' : member ? '✓' : 'open'}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center gap-2">
                    <button
                      onClick={() => {
                        setSelectedGroupId(group.id);
                        setActiveTab('dashboard');
                      }}
                      className="flex-1 py-2 px-3 bg-[#0047FF] hover:bg-[#0036cc] text-white rounded-xl text-xs font-semibold transition-all text-center cursor-pointer"
                    >
                      Open Dashboard
                    </button>
                  </div>
                </div>
              );
            })}
            {availableGroups.length === 0 && <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><Users2 className="w-9 h-9 mx-auto text-slate-400 mb-3"/><h3 className="font-bold text-slate-900">No open Osusu groups yet</h3><p className="text-sm text-slate-500 mt-1">Available circles will appear here as soon as they are published.</p></div>}
          </div>
        </div>
      )}

      {/* VIEW 2: DEDICATED CIRCLE DASHBOARD */}
      {activeTab === 'dashboard' && selectedGroup && (
        <div className="space-y-6">
          {/* Circle Selector Header */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src={selectedGroup.productImage}
                alt={selectedGroup.productName}
                className="w-14 h-14 rounded-xl object-cover bg-slate-100 shrink-0"
              />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 font-display">{selectedGroup.title}</h2>
                  <span className="text-xs bg-blue-100 text-[#0047FF] font-semibold px-2 py-0.5 rounded font-mono">
                    Round {Math.max(1, selectedGroup.currentCycle - 3)}/{selectedGroup.totalCycles}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{selectedGroup.productName}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
              >
                {osusuGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    Switch Circle: {g.title}
                  </option>
                ))}
              </select>

              <button
                onClick={() => handleSimulateAlerts(selectedGroup)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
                title="Send WhatsApp & Email Reminders"
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden sm:inline">Dispatch Reminders</span>
              </button>
            </div>
          </div>

          {/* Group Progress & Rotation Allocation Order */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Members Roster & Payment Statuses */}
            <div className="lg:col-span-8 bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-display">Participant Roster & Rotation Timeline</h3>
                  <p className="text-xs text-slate-500">Each member receives product delivery during their designated cycle.</p>
                </div>
                <span className="text-xs font-bold text-[#0047FF] font-mono">
                  {selectedGroup.members.length} / {selectedGroup.maxMembers - getReservedSlots(selectedGroup).length} Participant Slots Filled
                </span>
              </div>

              {/* Members List Cards */}
              <div className="space-y-3">                {selectedGroup.members.map((member) => {
                  const isCurrentCycleWinner = member.allocationPosition === selectedGroup.currentCycle;
                  return (
                    <div
                      key={member.userId}
                      className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isCurrentCycleWinner
                          ? 'border-[#0047FF] bg-blue-50/40 ring-1 ring-[#0047FF]/30'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-slate-200 overflow-hidden shrink-0">
                          <img src={member.avatar} alt={member.name} className="w-full h-full object-cover" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{member.name}</span>
                            <span className="text-xs font-mono font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                              Slot #{member.allocationPosition}
                            </span>
                            {isCurrentCycleWinner && (
                              <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded uppercase">
                                Cycle {selectedGroup.currentCycle} Recipient 🎉
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                            <span>Country: {member.countryCode}</span>
                            <span>·</span>
                            <span>Delivery Status: {member.deliveryStatus}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 self-end sm:self-auto">
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider ${
                            member.paymentStatus === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800'
                              : member.paymentStatus === 'PENDING'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {member.paymentStatus}
                        </span>

                        {member.userId === 'current-user' && member.paymentStatus !== 'PAID' && (
                          <button
                            onClick={() => {
                              openPaymentModal(
                                `Cycle ${selectedGroup.currentCycle} Osusu Payment`,
                                selectedGroup.contributionPerCycleUSD,
                                `Osusu Cycle ${selectedGroup.currentCycle} Contribution`,
                                () => makeOsusuContribution(selectedGroup.id, 'current-user')
                              );
                            }}
                            className="py-1.5 px-3 bg-[#0047FF] hover:bg-[#0036cc] text-white rounded-lg text-xs font-semibold transition-colors"
                          >
                            Pay Contribution
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Open spots notice */}
              {selectedGroup.members.length < selectedGroup.maxMembers - getReservedSlots(selectedGroup).length && (
                <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-300 flex items-center justify-between">
                  <div className="text-xs text-slate-600">
                    <strong>{Math.max(0, selectedGroup.maxMembers - getReservedSlots(selectedGroup).length - selectedGroup.members.length)} participant slot(s) remaining</strong>. Choose any open allocation position.
                  </div>
                  <button
                    onClick={() => {
                      const reservedSlots = getReservedSlots(selectedGroup);
                      const nextPos = Array.from({ length: selectedGroup.maxMembers }, (_, index) => index + 1).find((slot) => !reservedSlots.includes(slot) && !selectedGroup.members.some((member) => member.allocationPosition === slot));
                      if (!nextPos) { window.alert('This group is full.'); return; }
                      const user = auth.currentUser;
                      if (!user) { window.alert('Please sign in or create a VISBUY account before applying to join an Osusu circle.'); setActiveView('customer-dashboard'); return; }
                      void (async () => {
                        const ownApplications = await getDocs(query(collection(db, 'osusuApplications'), where('uid', '==', user.uid)));
                        const existing = ownApplications.docs.map(entry => entry.data()).find(app => app.groupId === selectedGroup.id && app.status === 'APPROVED');
                        const pending = ownApplications.docs.map(entry => entry.data()).find(app => app.groupId === selectedGroup.id && app.status === 'PENDING');
                        if (existing) { openPaymentModal(`Join ${selectedGroup.title}`, selectedGroup.contributionPerCycleUSD, `Osusu Slot #${nextPos} Contribution`, () => {}, { countryCode: selectedGroup.countryCode, paymentMode: 'osusu', osusuGroupId: selectedGroup.id, osusuPosition: nextPos }); return; }
                        if (pending) { window.alert('Your identity document is still being reviewed by VISBUY. We will enable joining once it is approved.'); return; }
                        setApplicationPosition(nextPos); setApplicationError(''); setIsJoinApplicationOpen(true);
                      })().catch(error => window.alert(error instanceof Error ? error.message : 'Could not check your Osusu application status.'));
                    }}
                    className="py-1.5 px-3 bg-[#0047FF] text-white rounded-lg text-xs font-semibold hover:bg-[#0036cc] transition-colors"
                  >
                    Join Available Slot
                  </button>
                </div>
              )}
            </div>

            {/* Right: Group Ledger & Governance Rules */}
            <div className="lg:col-span-4 space-y-4">
              {/* Financial Ledger Summary */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 font-display">Escrow Ledger Summary</h3>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cycle Contribution:</span>
                    <strong className="text-slate-900 font-mono">
                      {formatPrice(selectedGroup.contributionPerCycleUSD)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Group Pool:</span>
                    <strong className="text-slate-900 font-mono">
                      {formatPrice(selectedGroup.totalPriceUSD)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Commencement Date:</span>
                    <span className="text-slate-700 font-medium">{selectedGroup.commencementDate}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Dispute Status:</span>
                    <span className="text-emerald-700 font-semibold">Zero Active Disputes</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <button
                    onClick={() => {
                      openPaymentModal(
                        `Osusu Cycle Contribution: ${selectedGroup.title}`,
                        selectedGroup.contributionPerCycleUSD,
                        `Cycle #${selectedGroup.currentCycle} Contribution`,
                        () => makeOsusuContribution(selectedGroup.id, 'current-user')
                      );
                    }}
                    className="w-full py-2.5 px-3 bg-[#0047FF] hover:bg-[#0036cc] text-white text-xs font-semibold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Pay My Cycle Contribution ({formatPrice(selectedGroup.contributionPerCycleUSD)})</span>
                  </button>
                </div>
              </div>

              {/* Osusu Policy Rules */}
              <div className="bg-blue-50 p-5 rounded-2xl border border-blue-100 space-y-3 text-xs text-slate-700">
                <div className="flex items-center gap-2 text-blue-900 font-bold">
                  <ShieldCheck className="w-4 h-4 text-[#0047FF]" />
                  <span>VISBUY Osusu Guarantee & Rules</span>
                </div>
                <ul className="space-y-1.5 text-[11px] leading-relaxed list-disc pl-4 text-slate-600">
                  <li><strong>Rotating Allocation:</strong> Reserved positions are selected when a circle is created. Eight-member circles reserve one position; ten-member circles reserve two or three positions. All remaining positions are available to verified participants.</li>
                  <li><strong>Missed Payments:</strong> 3-day grace period before automatic replacement from waitlist.</li>
                  <li><strong>Escrow Guarantee:</strong> Products are pre-reserved in VISBUY inventory before cycle 1 starts.</li>
                  <li><strong>Dispute Resolution:</strong> Visibyl Technologies acts as licensed escrow arbiter.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {isJoinApplicationOpen && selectedGroup && (
        <div className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={submitJoinApplication} className="w-full max-w-lg bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4"><div><h2 className="text-xl font-bold text-slate-900">Osusu Membership Application</h2><p className="text-sm text-slate-500 mt-1">{selectedGroup.title} · Slot #{applicationPosition}</p></div><button type="button" onClick={() => setIsJoinApplicationOpen(false)} className="text-slate-500 text-xl" aria-label="Close">×</button></div>
            <div className="rounded-xl bg-blue-50 border border-blue-100 p-3 text-sm text-blue-900">Identity verification is required before anyone can join an Osusu circle. Your ID card is stored in a private Cloudflare R2 bucket and is not published with your profile.</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-sm font-semibold text-slate-700 sm:col-span-2">Full legal name (from your VISBUY profile)
                <input readOnly value={profileLegalName || 'Loading profile name…'} className="block w-full mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700" />
                <span className="mt-1 block text-xs font-normal text-slate-500">Your ID must show this same name. Update your account profile first if it is incorrect.</span>
              </label>
              <label className="block text-sm font-semibold text-slate-700 sm:col-span-2">Residential address
                <textarea required value={applicationAddress} onChange={e => setApplicationAddress(e.target.value)} rows={2} placeholder="House number, street, area, city, state" className="block w-full mt-1.5 rounded-xl border border-slate-200 px-3 py-3 text-sm" />
              </label>
              <label className="block text-sm font-semibold text-slate-700">Second phone number
                <input required type="tel" value={applicationSecondPhone} onChange={e => setApplicationSecondPhone(e.target.value)} placeholder="+234…" className="block w-full mt-1.5 rounded-xl border border-slate-200 px-3 py-3 text-sm" />
              </label>
              <label className="block text-sm font-semibold text-slate-700">ID type
                <select value={applicationIdType} onChange={e => setApplicationIdType(e.target.value)} className="block w-full mt-1.5 rounded-xl border border-slate-200 px-3 py-3 text-sm">
                  <option>National Identification Number (NIN) slip/card</option><option>International Passport</option><option>Driver’s Licence</option><option>Voter’s Card</option>
                </select>
              </label>
              <label className="block text-sm font-semibold text-slate-700 sm:col-span-2">Upload government-issued ID card (JPEG, PNG, WebP or PDF; max 5 MB)
                <input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setApplicationFile(e.target.files?.[0] || null)} className="block w-full mt-1.5 text-sm border border-slate-200 rounded-xl p-3" />
              </label>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-600"><input required type="checkbox" checked={nameMatchConfirmed} onChange={e => setNameMatchConfirmed(e.target.checked)} className="mt-0.5" /><span>I confirm that the full name on my uploaded ID matches the full legal name shown on my VISBUY profile.</span></label>
            {applicationError && <p role="alert" className="text-sm text-red-600">{applicationError}</p>}
            <div className="flex gap-3"><button type="button" onClick={() => setIsJoinApplicationOpen(false)} className="flex-1 rounded-xl border border-slate-200 py-3 text-sm font-semibold">Cancel</button><button disabled={applicationBusy} className="flex-1 rounded-xl bg-[#0047FF] text-white py-3 text-sm font-semibold disabled:opacity-60">{applicationBusy ? 'Submitting securely…' : 'Submit verification details'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
