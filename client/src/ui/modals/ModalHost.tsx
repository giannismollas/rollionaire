import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Check, Copy, Crown, DoorOpen, Gamepad2, Hash, Lock, LogOut, Search, Send, Settings, Share2, Sparkles, UserPlus, Users, X } from 'lucide-react';
import { normalizePublicId } from '@shared/ids';
import { OPTIONAL_SLOTS, RARITY_INFO, CATEGORY_INFO, type EquipSlot } from '@shared/cosmetics';
import { colorHex } from '@shared/brand';
import { useCatalog } from '../../lib/catalog';
import { AccountModal, CheckoutModal, ForgotModal, ReportModal, ResetModal } from './AccountModals';
import { useUI } from '../../store/ui';
import { useSession } from '../../store/session';
import { useFriends, useRoom } from '../../store/room';
import { createRoom, invitePlayer, joinRoom, leaveRoom, roomInvite } from '../../lib/actions';
import { Avatar, Gems, Modal, PlayerId, Segmented, Switch, canShare, copyText, shareOrCopy } from '../components';
import { ItemPreview } from '../screens/ShopScreen';
import { startSpinPreview } from '../../three/thumbs';
import { sfx } from '../../lib/audio';
import { getStage } from '../../three/Stage';

export function ModalHost() {
  const modal = useUI((s) => s.modal);
  const close = () => useUI.getState().closeModal();
  if (!modal) return null;
  switch (modal.kind) {
    case 'settings':
      return <SettingsModal onClose={close} />;
    case 'friends':
      return <FriendsModal onClose={close} />;
    case 'invite':
      return <InviteModal onClose={close} />;
    case 'create':
      return <CreateModal onClose={close} />;
    case 'join':
      return null;
    case 'upgrade':
      return <UpgradeModal onClose={close} />;
    case 'item':
      return <ItemModal itemId={modal.itemId} onClose={close} />;
    case 'rules':
      return <RulesModal onClose={close} />;
    case 'confirmLeave':
      return <ConfirmLeave onClose={close} />;
    case 'checkout':
      return <CheckoutModal paymentId={modal.paymentId} packId={modal.packId} onClose={close} />;
    case 'report':
      return <ReportModal targetId={modal.targetId} targetName={modal.targetName} onClose={close} />;
    case 'forgot':
      return <ForgotModal onClose={close} />;
    case 'reset':
      return <ResetModal token={modal.token} onClose={close} />;
    case 'account':
      return <AccountModal onClose={close} />;
  }
}

function SettingsModal({ onClose }: { onClose(): void }) {
  const s = useUI((st) => st.settings);
  const set = useUI((st) => st.updateSettings);
  return (
    <Modal onClose={onClose} title="Settings" icon={<Settings className="modal-ico" />}>
      <div className="modal-body col settings-modal">
        <div className="setting-row">
          <div className="grow">
            <div className="setting-label">Graphics</div>
            <div className="setting-hint dim">High adds tilt-shift depth of field and anti-aliasing</div>
          </div>
          <Segmented
            value={s.quality}
            onChange={(v) => set({ quality: v })}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ]}
          />
        </div>
        <div className="setting-row">
          <div className="grow">
            <div className="setting-label">Camera follows miniatures</div>
          </div>
          <Switch on={s.followCam} onChange={(v) => set({ followCam: v })} />
        </div>
        <div className="divider" />
        {(
          [
            ['master', 'Master volume'],
            ['sfx', 'Effects'],
            ['music', 'Music'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="setting-row">
            <div className="setting-label slider-label">{label}</div>
            <input type="range" min={0} max={1} step={0.05} value={s[key]} onChange={(e) => set({ [key]: parseFloat(e.target.value) })} />
          </div>
        ))}
        <div className="setting-row">
          <div className="grow">
            <div className="setting-label">Background music</div>
          </div>
          <Switch on={s.musicOn} onChange={(v) => set({ musicOn: v })} />
        </div>
        <div className="divider" />
        <div className="dim kbd-help">
          <span className="kbd">Space</span> roll / end turn · <span className="kbd">B</span> buy · <span className="kbd">A</span> auction ·{' '}
          <span className="kbd">Q</span>/<span className="kbd">E</span> rotate · drag to orbit · scroll to zoom
        </div>
      </div>
    </Modal>
  );
}

function FriendsModal({ onClose }: { onClose(): void }) {
  const data = useFriends((s) => s.data);
  const room = useRoom((s) => s.room);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void useFriends.getState().refresh();
  }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const msg = await useFriends.getState().request(name.trim());
      useUI.getState().toast('success', msg);
      setName('');
    } catch (err) {
      useUI.getState().toast('error', (err as Error).message);
    }
    setBusy(false);
  };

  const status = (p: { status: string; roomCode?: string }) =>
    ({ offline: 'Offline', online: 'Online', lobby: 'In a lobby', playing: 'In a game' })[p.status] ?? p.status;

  const me = useSession((s) => s.user);

  return (
    <Modal onClose={onClose} title="Friends" icon={<Users className="modal-ico" />}>
      <div className="modal-body col">
        {me && (
          <div className="my-id-card">
            <div className="grow">
              <div className="eyebrow">Your player ID</div>
              <p className="dim">Share it — friends can add you or invite you to their table with it.</p>
            </div>
            <PlayerId id={me.publicId} />
          </div>
        )}
        <form className="row" onSubmit={add}>
          <div className="input-icon grow">
            <Search />
            <input className="input" placeholder="Add friend by name or #ID" value={name} onChange={(e) => setName(e.target.value)} maxLength={16} spellCheck={false} />
          </div>
          <button className="btn btn-primary" disabled={busy || !name.trim()}>
            <UserPlus /> Add
          </button>
        </form>

        {data.incoming.length > 0 && (
          <>
            <div className="eyebrow">Requests</div>
            {data.incoming.map((f) => (
              <div key={f.id} className="friend-row card">
                <Avatar name={f.username} color={f.avatarColor} token={f.token} size="sm" />
                <b className="grow">{f.username}</b>
                <button className="btn btn-primary btn-sm" onClick={() => void useFriends.getState().respond(f.id, true)}>
                  <Check /> Accept
                </button>
                <button className="btn btn-ghost btn-sm icon-btn" onClick={() => void useFriends.getState().respond(f.id, false)} aria-label="Decline">
                  <X />
                </button>
              </div>
            ))}
          </>
        )}

        <div className="eyebrow">Friends · {data.friends.length}</div>
        {data.friends.length === 0 ? (
          <p className="dim">No friends yet. Add someone by their username or player ID — or share your table’s invite link.</p>
        ) : (
          <div className="friend-list scroll">
            {data.friends.map((f) => {
              const inMyRoom = room && f.presence.roomCode === room.code;
              return (
                <div key={f.id} className="friend-row card">
                  <Avatar name={f.username} color={f.avatarColor} token={f.token} size="sm" />
                  <div className="grow">
                    <b>{f.username}</b> <span className="level-pill">{f.level}</span>
                    <div className="friend-status dim">
                      <span className={`dot ${f.presence.status}`} /> {status(f.presence)}
                      {f.publicId && <span className="friend-id">#{f.publicId}</span>}
                    </div>
                  </div>
                  {room && room.status === 'lobby' && f.presence.status !== 'offline' && !inMyRoom && (
                    <button className="btn btn-violet btn-sm" onClick={() => roomInvite(f.id)}>
                      <Sparkles /> Invite
                    </button>
                  )}
                  {!room && f.presence.status === 'lobby' && f.presence.roomCode && (
                    <button
                      className="btn btn-cyan btn-sm"
                      onClick={() => {
                        void joinRoom(f.presence.roomCode!);
                        onClose();
                      }}
                    >
                      <DoorOpen /> Join
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm icon-btn" title="Remove friend" onClick={() => void useFriends.getState().remove(f.id)}>
                    <X />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {data.outgoing.length > 0 && <p className="dim">Pending: {data.outgoing.map((f) => f.username).join(', ')}</p>}
      </div>
    </Modal>
  );
}

/** Invite to the current table: by player ID, by link, or from the friends list. */
function InviteModal({ onClose }: { onClose(): void }) {
  const room = useRoom((s) => s.room);
  const me = useSession((s) => s.user);
  const friends = useFriends((s) => s.data.friends);
  const [pid, setPid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [invited, setInvited] = useState<Set<string>>(new Set());
  useEffect(() => {
    void useFriends.getState().refresh();
  }, []);
  // The table closed or the game started under us: nothing left to invite to.
  useEffect(() => {
    if (!room || room.status !== 'lobby') onClose();
  }, [room, onClose]);
  if (!room || !me) return null;

  const link = `${location.origin}/r/${room.code}`;
  const humans = room.seats.filter((s) => !s.isBot).length;
  const open = room.settings.maxPlayers - humans;
  const id = normalizePublicId(pid);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setBusy(true);
    setError(null);
    const err = await invitePlayer(id);
    setBusy(false);
    if (err) setError(err);
    else setPid('');
  };

  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true);
      sfx('pop');
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const share = async () => {
    const didCopy = await shareOrCopy({ title: room.settings.name, text: `${me.username} invited you to play Rollionaire — join my table:`, url: link });
    if (didCopy) useUI.getState().toast('success', 'Invite link copied');
  };

  const status = (p: { status: string }) => ({ offline: 'Offline', online: 'Online', lobby: 'In a lobby', playing: 'In a game' })[p.status] ?? p.status;

  return (
    <Modal onClose={onClose} title="Invite players" icon={<UserPlus className="modal-ico" />}>
      <div className="modal-body col invite-modal">
        <p className="muted">
          {open > 0 ? (
            <>
              <b>{open}</b> open {open === 1 ? 'seat' : 'seats'} at <b>{room.settings.name}</b>
              {room.seats.some((s) => s.isBot) && ' — bots give up their seat when players join'}.
            </>
          ) : (
            'Your table is full.'
          )}
        </p>

        <section className="invite-section">
          <div className="eyebrow">Invite by player ID</div>
          <form className="row" onSubmit={send}>
            <div className="input-icon grow pid-input">
              <Hash />
              <input
                className="input"
                value={pid}
                onChange={(e) => {
                  setPid(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                  setError(null);
                }}
                onPaste={(e) => {
                  const pasted = normalizePublicId(e.clipboardData.getData('text'));
                  if (pasted) {
                    e.preventDefault();
                    setPid(pasted);
                    setError(null);
                  }
                }}
                placeholder="K7Q2XM"
                aria-label="Player ID"
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
            </div>
            <button className="btn btn-primary" disabled={busy || !id || open <= 0}>
              <Send /> Invite
            </button>
          </form>
          {error ? <div className="form-error">{error}</div> : <p className="dim invite-hint">They get a pop-up to join if they’re online. Ask them for the ID on their home screen.</p>}
        </section>

        <section className="invite-section">
          <div className="eyebrow">Or send the link</div>
          <div className="link-box">
            <span className="link-text mono" title={link}>
              {link.replace(/^https?:\/\//, '')}
            </span>
            <button className="btn btn-sm" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
            </button>
            {canShare() && (
              <button className="btn btn-sm btn-violet" onClick={() => void share()}>
                <Share2 /> Share
              </button>
            )}
          </div>
          <p className="dim invite-hint">
            Anyone with the link can sit down — no account needed, they play as a guest. Table code <b className="mono">{room.code}</b>.
          </p>
        </section>

        {friends.length > 0 && (
          <section className="invite-section">
            <div className="eyebrow">Friends</div>
            <div className="friend-list scroll invite-friends">
              {friends.map((f) => {
                const seated = room.seats.some((s) => s.id === f.id);
                const online = f.presence.status !== 'offline';
                return (
                  <div key={f.id} className={`friend-row card ${online ? '' : 'offline'}`}>
                    <Avatar name={f.username} color={f.avatarColor} token={f.token} size="sm" />
                    <div className="grow">
                      <b>{f.username}</b>
                      <div className="friend-status dim">
                        <span className={`dot ${f.presence.status}`} /> {seated ? 'At your table' : status(f.presence)}
                      </div>
                    </div>
                    {!seated && online && (
                      <button
                        className="btn btn-violet btn-sm"
                        disabled={invited.has(f.id) || open <= 0}
                        onClick={() => {
                          roomInvite(f.id);
                          setInvited(new Set(invited).add(f.id));
                        }}
                      >
                        {invited.has(f.id) ? <Check /> : <Sparkles />} {invited.has(f.id) ? 'Invited' : 'Invite'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="my-id-line dim">
          Your player ID <PlayerId id={me.publicId} size="sm" />
        </div>
      </div>
    </Modal>
  );
}

function CreateModal({ onClose }: { onClose(): void }) {
  const user = useSession((s) => s.user);
  const [name, setName] = useState(`${user?.username ?? 'My'}'s table`);
  const [priv, setPriv] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose} title="Create a table" icon={<Gamepad2 className="modal-ico" />}>
      <form
        className="modal-body col"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await createRoom({ name, isPrivate: priv });
          setBusy(false);
          if (ok) onClose();
        }}
      >
        <div className="field">
          <label>Table name</label>
          <input className="input" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="setting-row">
          <div className="grow">
            <div className="setting-label">
              <Lock size={14} /> Private
            </div>
            <div className="setting-hint dim">Only people with the code or an invite can join</div>
          </div>
          <Switch on={priv} onChange={setPriv} />
        </div>
        <p className="dim">You can tweak house rules, add bots and invite friends in the lobby.</p>
        <button className="btn btn-primary btn-lg" disabled={busy || !name.trim()}>
          Create table
        </button>
      </form>
    </Modal>
  );
}

function UpgradeModal({ onClose }: { onClose(): void }) {
  const user = useSession((s) => s.user);
  const [username, setUsername] = useState(user?.username ?? '');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose} title="Save your progress" icon={<Crown className="modal-ico" />}>
      <form
        className="modal-body col"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await useSession.getState().upgrade(username.trim(), password, email.trim() || undefined);
            useUI.getState().toast('success', 'Account created — your progress is safe!');
            sfx('buy');
            onClose();
          } catch (err) {
            setError((err as Error).message);
          }
          setBusy(false);
        }}
      >
        <p className="muted">Keep your gems, items and stats. You can sign in from any device.</p>
        <div className="field">
          <label>Username</label>
          <input className="input" value={username} maxLength={16} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </div>
        <div className="field">
          <label>
            Email <span className="dim">(optional)</span>
          </label>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <div className="field">
          <label>Password</label>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 6 characters" />
        </div>
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary btn-lg" disabled={busy || !username || password.length < 6}>
          Create account
        </button>
      </form>
    </Modal>
  );
}

function ItemModal({ itemId, onClose }: { itemId: string; onClose(): void }) {
  const item = useCatalog((s) => s.byId[itemId]);
  const price = useCatalog((s) => s.prices[itemId] ?? item?.price ?? 0);
  const user = useSession((s) => s.user);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const tint = colorHex(user?.avatarColor ?? 'violet');

  useEffect(() => {
    if (!item || !canvasRef.current || (item.category !== 'token' && item.category !== 'dice')) return;
    return startSpinPreview(canvasRef.current, item.category, item.id, tint);
  }, [item, tint]);

  if (!item || !user) return null;
  const owned = !!item.free || user.inventory.includes(item.id);
  const slot = item.category as EquipSlot;
  const equipped = item.category !== 'emote' && (user.equipped as unknown as Record<string, string | null>)[slot] === item.id;
  const rarity = RARITY_INFO[item.rarity];
  const canUnequip = equipped && OPTIONAL_SLOTS.includes(slot);

  const buy = async () => {
    setBusy(true);
    const ok = await useSession.getState().buy(item.id);
    setBusy(false);
    if (ok) {
      sfx('buy');
      getStage()?.fx.confetti(getStage()!.tilePos(0), 80, 0.7);
      useUI.getState().toast('success', `${item.name} unlocked!`);
    }
  };
  const equip = async () => {
    setBusy(true);
    const ok = await useSession.getState().equip(item.id);
    setBusy(false);
    if (ok) sfx('pop');
  };
  const unequip = async () => {
    setBusy(true);
    await useSession.getState().unequip(slot);
    setBusy(false);
  };

  return (
    <Modal onClose={onClose} className={`item-modal rarity-${item.rarity}`}>
      <div className="item-modal-art" style={{ ['--rc' as string]: rarity.color }}>
        {item.category === 'token' || item.category === 'dice' ? <canvas ref={canvasRef} width={512} height={512} /> : <ItemPreview item={item} size={180} />}
      </div>
      <div className="modal-body col">
        <div className="row">
          <span className="badge" style={{ background: `color-mix(in srgb, ${rarity.color} 18%, transparent)`, color: rarity.color }}>
            {rarity.name}
          </span>
          <span className="badge">{CATEGORY_INFO[item.category].name}</span>
        </div>
        <h2 className="item-modal-name">{item.name}</h2>
        <p className="muted">{item.description}</p>
        {item.category === 'board' && <p className="dim">Board themes change your view of every game — the island, sky and board colors.</p>}
        {item.category === 'emote' && <p className="dim">Use emotes during games from the sticker button.</p>}
        {item.category === 'trail' && <p className="dim">Everyone at the table sees your trail every time your token hops.</p>}
        {item.category === 'celebration' && <p className="dim">Plays when you buy a property and when you win a game.</p>}
        {item.category === 'title' && <p className="dim">Shown under your name in lobbies and on your player card.</p>}
        {item.category === 'frame' && <p className="dim">A border around your player card and lobby seat.</p>}
        {!item.active && <p className="dim">This item is retired from the shop — owners keep it forever.</p>}
        <div className="row item-modal-actions">
          {owned ? (
            item.category === 'emote' ? (
              <span className="badge badge-lime">
                <Check size={12} /> Owned
              </span>
            ) : equipped ? (
              <>
                <button className="btn btn-lg grow" disabled>
                  <Check /> Equipped
                </button>
                {canUnequip && (
                  <button className="btn btn-lg" disabled={busy} onClick={() => void unequip()}>
                    Unequip
                  </button>
                )}
              </>
            ) : (
              <button className="btn btn-primary btn-lg grow" disabled={busy} onClick={() => void equip()}>
                Equip
              </button>
            )
          ) : item.active ? (
            <button className="btn btn-primary btn-lg grow" disabled={busy || user.gems < price} onClick={() => void buy()}>
              Buy for <Gems amount={price} size={18} />
            </button>
          ) : (
            <button className="btn btn-lg grow" disabled>
              Not for sale
            </button>
          )}
        </div>
        {!owned && item.active && user.gems < price && (
          <p className="dim">
            You need {(price - user.gems).toLocaleString('en-US')} more gems.{' '}
            <button
              className="link-btn"
              onClick={() => {
                onClose();
                useUI.getState().setScreen('shop');
              }}
            >
              Get gems
            </button>
          </p>
        )}
      </div>
    </Modal>
  );
}

function RulesModal({ onClose }: { onClose(): void }) {
  return (
    <Modal onClose={onClose} wide title="How to play" icon={<BookOpen className="modal-ico" />}>
      <div className="modal-body rules">
        <div className="rules-grid">
          <div className="rule card">
            <h3>🎲 Roll & move</h3>
            <p>Roll two dice and move clockwise. Doubles let you roll again — but three doubles in a row sends you straight to Jail.</p>
          </div>
          <div className="rule card">
            <h3>🏠 Buy districts</h3>
            <p>Land on an unowned property to buy it. Skip it and it goes to auction for everyone. Own a whole district to double its base rent.</p>
          </div>
          <div className="rule card">
            <h3>🏗️ Build</h3>
            <p>With a full district you can build houses evenly — up to four, then a hotel. Rent skyrockets with every building.</p>
          </div>
          <div className="rule card">
            <h3>💸 Pay rent</h3>
            <p>Landing on someone’s property means paying rent. Transit lines pay more the more you own; utilities pay a multiple of the dice.</p>
          </div>
          <div className="rule card">
            <h3>🤝 Trade</h3>
            <p>Make offers any time: cash, properties and Jail Passes. Swapping pieces to complete districts is how games are won.</p>
          </div>
          <div className="rule card">
            <h3>🏦 Mortgage</h3>
            <p>Short on cash? Sell buildings for half price or mortgage properties. Unmortgaging costs 10% interest.</p>
          </div>
          <div className="rule card">
            <h3>🚔 Jail</h3>
            <p>Busted? Pay $50, use a Jail Pass, or try to roll doubles. After three failed tries you pay and move.</p>
          </div>
          <div className="rule card">
            <h3>👑 Win</h3>
            <p>Players who can’t pay their debts go bankrupt. Last one standing wins — or the richest when the round limit hits.</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function ConfirmLeave({ onClose }: { onClose(): void }) {
  const room = useRoom((s) => s.room);
  const playing = room?.status === 'playing';
  return (
    <Modal onClose={onClose} title={playing ? 'Leave the game?' : 'Leave the table?'} icon={<LogOut className="modal-ico" />}>
      <div className="modal-body col">
        <p className="muted">{playing ? 'You will forfeit — your properties go back to the bank and you will not earn rewards for this match.' : 'You can rejoin with the table code.'}</p>
        <div className="row">
          <button
            className="btn btn-danger btn-lg grow"
            onClick={() => {
              leaveRoom();
              onClose();
            }}
          >
            <LogOut /> {playing ? 'Forfeit & leave' : 'Leave'}
          </button>
          <button className="btn btn-lg" onClick={onClose}>
            Stay
          </button>
        </div>
      </div>
    </Modal>
  );
}
