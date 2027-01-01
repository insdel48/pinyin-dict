// Adapted from mili-tts v0.3.1 web/wasm (Apache-2.0). One voice per worker.
use chibi_tts::{
    film::FilmAdapter,
    model::{Model, Options},
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Voice {
    model: Model<'static>,
    film: FilmAdapter<'static>,
}

#[wasm_bindgen]
impl Voice {
    #[wasm_bindgen(constructor)]
    pub fn new(trunk: Vec<u8>, adapter: Vec<u8>) -> Result<Voice, String> {
        // GGUF tensors borrow the buffers until the worker is terminated.
        let model = Model::new(&chibi_core::gguf::read(trunk.leak())?)?;
        let film = FilmAdapter::new(&chibi_core::gguf::read(adapter.leak())?, &model.config)?;
        Ok(Voice { model, film })
    }
    pub fn speak(
        &self,
        bytes: &[u8],
        speed: f32,
        pitch_shift: f32,
        pitch_range: f32,
    ) -> Result<Vec<f32>, String> {
        let (ids, tones): (Vec<usize>, Vec<usize>) = bytes
            .iter()
            .map(|&x| {
                let n = x as usize;
                if n < 34 {
                    (n, 0)
                } else {
                    (34 + (n - 34) / 5, (n - 34) % 5 + 1)
                }
            })
            .unzip();
        let options = Options {
            voice: 0,
            speed,
            pitch_shift,
            pitch_range,
            seed: 1,
        };
        let out = self.model.synthesize_with_film::<String>(
            &ids,
            &tones,
            &options,
            Some(&self.film),
            None,
            None,
            Ok,
        )?;
        Ok(out.audio)
    }
}
