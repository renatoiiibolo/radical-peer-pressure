"""Singlet yield of a model radical pair as a function of the angle between the
magnetic field and the molecular axis.

Model: two electron spins (S = 1/2) and one nuclear spin (I = 1/2) on radical 1.
  H = gamma B . (S1 + S2) + I . A . S1,   A = diag(Ax, Ax, Az)  (axial hyperfine tensor)
The pair starts in the singlet state and recombines with equal rate k from the singlet and
triplet states (Haberkorn). The singlet yield is
  Phi_S = k * integral_0^inf exp(-k t) Tr[P_S rho(t)] dt,   rho(0) = P_S (x) 1_n / 2.
Units: angular frequencies in rad/us, fields in microtesla.
"""
import numpy as np

GAMMA_E = 1.76085963e5          # electron gyromagnetic ratio, rad / (us * T)
sx = np.array([[0, 1], [1, 0]], dtype=complex) / 2
sy = np.array([[0, -1j], [1j, 0]], dtype=complex) / 2
sz = np.array([[1, 0], [0, -1]], dtype=complex) / 2
I2 = np.eye(2, dtype=complex)

def op(a, which):
    """Operator a acting on spin `which` (0 = e1, 1 = e2, 2 = nucleus) of three spins."""
    mats = [I2, I2, I2]
    mats[which] = a
    return np.kron(np.kron(mats[0], mats[1]), mats[2])

S1 = [op(s, 0) for s in (sx, sy, sz)]
S2 = [op(s, 1) for s in (sx, sy, sz)]
In = [op(s, 2) for s in (sx, sy, sz)]
P_S = np.eye(8) / 4 - sum(S1[i] @ S2[i] for i in range(3))
RHO0 = P_S / 2

def hamiltonian(theta_deg, B_uT, Ax_mT, Az_mT):
    th = np.radians(theta_deg)
    B = np.array([np.sin(th), 0.0, np.cos(th)]) * B_uT * 1e-6        # tesla, molecular frame
    A = np.diag([Ax_mT, Ax_mT, Az_mT]) * 1e-3 * GAMMA_E              # rad/us
    H = sum(GAMMA_E * B[i] * (S1[i] + S2[i]) for i in range(3))
    for a in range(3):
        H = H + A[a, a] * In[a] @ S1[a]
    return H

def yield_eig(theta_deg, B_uT, Ax, Az, k):
    """Singlet yield from the eigen-decomposition of H."""
    E, V = np.linalg.eigh(hamiltonian(theta_deg, B_uT, Ax, Az))
    P = V.conj().T @ P_S @ V
    R = V.conj().T @ RHO0 @ V
    w = E[:, None] - E[None, :]                   # E_m - E_n
    return float(np.real(np.sum(P.T * R * k / (k + 1j * w))))

def yield_liouville(theta_deg, B_uT, Ax, Az, k):
    """Independent check: solve (k + i ad_H) X = rho0 in Liouville space (column-stacking vec)."""
    H = hamiltonian(theta_deg, B_uT, Ax, Az)
    L = np.kron(np.eye(8), H) - np.kron(H.T, np.eye(8))          # vec([H, X]) with column stacking
    X = np.linalg.solve(k * np.eye(64) + 1j * L, RHO0.reshape(-1, order='F'))
    return float(np.real(k * np.trace(P_S @ X.reshape(8, 8, order='F'))))
