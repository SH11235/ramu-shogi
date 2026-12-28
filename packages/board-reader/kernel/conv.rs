// rustc --edition 2021 --target wasm32-unknown-unknown --crate-type cdylib -O -C target-feature=+simd128 -C panic=abort -C strip=symbols kernel/conv.rs -o src/conv.wasm
#![no_std]
use core::arch::wasm32::*;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}

// Layout in floats: input/output, zero-padded input.
// The JS caller allocates this workspace immediately after __heap_base.
const N: usize = 16 * 32 * 32;
const PAD: usize = 16 * 34 * 34;
#[no_mangle]
pub extern "C" fn workspace() -> usize {
    N + PAD
}

// Process two rows of eight adjacent pixels for each output channel. Padding is shared
// across output channels. The rightmost load ends at the last padded pixel.
unsafe fn layer<const S: usize, const I: usize, const O: usize, const POOL: bool>(
    x: *mut f32,
    weights: *const f32,
) -> *const f32 {
    let t = S + 2;
    let pad = x.add(N);

    core::ptr::write_bytes(pad, 0, I * t * t);
    for c in 0..I {
        for y in 0..S {
            core::ptr::copy_nonoverlapping(
                x.add((c * S + y) * S),
                pad.add((c * t + y + 1) * t + 1),
                S,
            );
        }
    }
    for o in 0..O {
        let bias = f32x4_splat(*weights.add(o));
        let w = weights.add(O + o * I * 9);
        for row in 0..S / 2 {
            let y = row * 2;
            for j in 0..S / 8 {
                let mut a = bias;
                let mut b = bias;
                let mut lo = bias;
                let mut hi = bias;
                for c in 0..I {
                    let k = w.add(c * 9);
                    let q = pad.add((c * t + y) * t + 8 * j);
                    macro_rules! tap {
                        ($n:expr,$d:expr) => {{
                            let v = f32x4_splat(*k.add($n));
                            a = f32x4_add(a, f32x4_mul(v, v128_load(q.add($d).cast())));
                            b = f32x4_add(b, f32x4_mul(v, v128_load(q.add($d + 4).cast())));
                            lo = f32x4_add(lo, f32x4_mul(v, v128_load(q.add($d + t).cast())));
                            hi = f32x4_add(hi, f32x4_mul(v, v128_load(q.add($d + t + 4).cast())));
                        }};
                    }
                    tap!(0, 0);
                    tap!(1, 1);
                    tap!(2, 2);
                    tap!(3, t);
                    tap!(4, t + 1);
                    tap!(5, t + 2);
                    tap!(6, 2 * t);
                    tap!(7, 2 * t + 1);
                    tap!(8, 2 * t + 2);
                }
                let zero = f32x4_splat(0.);
                if POOL {
                    // Reduce two adjacent rows before interleaving even and odd columns.
                    let left = f32x4_pmax(a, lo);
                    let right = f32x4_pmax(b, hi);
                    let even = i32x4_shuffle::<0, 2, 4, 6>(left, right);
                    let odd = i32x4_shuffle::<1, 3, 5, 7>(left, right);
                    let out = x.add((o * (S / 2) + row) * (S / 2) + j * 4);
                    v128_store(out.cast(), f32x4_pmax(f32x4_pmax(even, odd), zero));
                } else {
                    let out = x.add((o * S + y) * S + j * 8);
                    v128_store(out.cast(), f32x4_pmax(a, zero));
                    v128_store(out.add(4).cast(), f32x4_pmax(b, zero));
                    v128_store(out.add(S).cast(), f32x4_pmax(lo, zero));
                    v128_store(out.add(S + 4).cast(), f32x4_pmax(hi, zero));
                }
            }
        }
    }
    weights.add(O + O * I * 9)
}

// Fixed BCNN trunk. Input: 3x32x32 centered RGB, output: 64x4x4.
// Both pointers refer to disjoint, caller-owned ranges of linear memory.
#[no_mangle]
pub unsafe extern "C" fn trunk(x: *mut f32, w: *const f32) {
    let w = layer::<32, 3, 16, true>(x, w);
    let w = layer::<16, 16, 32, true>(x, w);
    let w = layer::<8, 32, 48, false>(x, w);
    layer::<8, 48, 64, true>(x, w);
}
